package services

import (
	"context"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"nihongo-dojo/internal/api/openapi/generated"
	"nihongo-dojo/internal/models"
)

const (
	SessionCookieName = "dojo_session"

	sessionTTL       = 90 * 24 * time.Hour
	rateLimitWindow  = 10 * time.Minute
	maxAuthRateHits  = 15
	pbkdf2Iterations = 100000
	pbkdf2SaltBytes  = 16
	pbkdf2KeyBytes   = 32
	minUsernameLen   = 3
	maxUsernameLen   = 64
	minPasswordLen   = 6
	maxPasswordLen   = 128
)

var dummyPasswordHash = mustHashPassword("dummy-timing-shield-password")

type rateBucket struct {
	hits    int
	resetAt time.Time
}

type authRateLimiter struct {
	mu      sync.Mutex
	buckets map[string]rateBucket
}

func newAuthRateLimiter() *authRateLimiter {
	return &authRateLimiter{buckets: make(map[string]rateBucket)}
}

func (rl *authRateLimiter) allow(key string, limit int, window time.Duration) bool {
	rl.mu.Lock()
	defer rl.mu.Unlock()

	now := time.Now()
	b, ok := rl.buckets[key]
	if !ok || now.After(b.resetAt) {
		rl.buckets[key] = rateBucket{hits: 1, resetAt: now.Add(window)}
		return true
	}
	if b.hits >= limit {
		return false
	}
	b.hits++
	rl.buckets[key] = b
	return true
}

func (s *service) AuthenticateSession(ctx context.Context, rawToken string) *models.SessionUser {
	tok := strings.TrimSpace(rawToken)
	if tok == "" {
		return nil
	}
	now := time.Now().UTC()
	user, err := s.repo.GetUserBySession(
		ctx,
		hashSHA256Hex(tok),
		now.Format(time.RFC3339),
		now.Add(sessionTTL).Format(time.RFC3339),
	)
	if err != nil {
		return nil
	}
	return user
}

func (s *service) GetAuthStatus(ctx context.Context) generated.AuthStatusResponse {
	ac := models.AuthContextFrom(ctx)
	res := generated.AuthStatusResponse{
		Authenticated: ac.User != nil,
	}
	if ac.User != nil {
		u := toGeneratedAuthUser(*ac.User)
		res.User = &u
	}
	return res
}

func (s *service) RegisterUser(ctx context.Context, req generated.CredentialsRequest) (generated.AuthUser, *models.ServiceError) {
	ac := models.AuthContextFrom(ctx)
	if !s.limiter.allow("reg:"+ac.ClientIP, maxAuthRateHits, rateLimitWindow) {
		return generated.AuthUser{}, models.NewServiceError(models.ErrorCodeRateLimited, errors.New("too many attempts; please wait a few minutes"))
	}

	username := strings.TrimSpace(req.Username)
	if err := validateUsername(username); err != nil {
		return generated.AuthUser{}, models.NewServiceError(models.ErrorCodeBadUserInput, err)
	}
	if err := validatePassword(req.Password); err != nil {
		return generated.AuthUser{}, models.NewServiceError(models.ErrorCodeBadUserInput, err)
	}

	if s.cfg.OwnerUsername != "" && strings.EqualFold(username, s.cfg.OwnerUsername) {
		return generated.AuthUser{}, models.NewServiceError(models.ErrorCodeConflict, errors.New("username is already taken"))
	}

	pwHash, err := hashPasswordPBKDF2(req.Password)
	if err != nil {
		return generated.AuthUser{}, models.NewServiceError(models.ErrorCodeInternal, err)
	}

	user, conflict, err := s.repo.CreateMemberUser(ctx, username, pwHash)
	if err != nil {
		return generated.AuthUser{}, models.NewServiceError(models.ErrorCodeInternal, err)
	}
	if conflict {
		return generated.AuthUser{}, models.NewServiceError(models.ErrorCodeConflict, errors.New("username is already taken"))
	}

	if err := s.issueSessionCookie(ctx, ac, user.ID); err != nil {
		return generated.AuthUser{}, models.NewServiceError(models.ErrorCodeInternal, err)
	}
	return toGeneratedAuthUser(user), nil
}

func (s *service) LoginUser(ctx context.Context, req generated.CredentialsRequest) (generated.AuthUser, *models.ServiceError) {
	ac := models.AuthContextFrom(ctx)
	if !s.limiter.allow("login:"+ac.ClientIP, maxAuthRateHits, rateLimitWindow) {
		return generated.AuthUser{}, models.NewServiceError(models.ErrorCodeRateLimited, errors.New("too many login attempts; please wait a few minutes"))
	}

	username := strings.TrimSpace(req.Username)
	if username == "" || req.Password == "" {
		return generated.AuthUser{}, models.NewServiceError(models.ErrorCodeBadUserInput, errors.New("username and password are required"))
	}

	// 1. Check reserved Owner credentials from .env
	if s.ownerLoginEnabled() && strings.EqualFold(username, s.cfg.OwnerUsername) {
		if !constantTimeStringEqual(req.Password, s.cfg.OwnerPassword) {
			return generated.AuthUser{}, models.NewServiceError(models.ErrorCodeUnauthorized, errors.New("invalid username or password"))
		}
		user, err := s.repo.UpsertOwnerUser(ctx, s.cfg.OwnerUsername)
		if err != nil {
			return generated.AuthUser{}, models.NewServiceError(models.ErrorCodeInternal, err)
		}
		if err := s.issueSessionCookie(ctx, ac, user.ID); err != nil {
			return generated.AuthUser{}, models.NewServiceError(models.ErrorCodeInternal, err)
		}
		return toGeneratedAuthUser(user), nil
	}

	// 2. Check registered Member credentials in SQLite
	member, pwHash, err := s.repo.GetMemberCredentials(ctx, strings.ToLower(username))
	if err != nil {
		return generated.AuthUser{}, models.NewServiceError(models.ErrorCodeInternal, err)
	}
	if member == nil {
		_ = verifyPasswordPBKDF2(req.Password, dummyPasswordHash)
		return generated.AuthUser{}, models.NewServiceError(models.ErrorCodeUnauthorized, errors.New("invalid username or password"))
	}
	if !verifyPasswordPBKDF2(req.Password, pwHash) {
		return generated.AuthUser{}, models.NewServiceError(models.ErrorCodeUnauthorized, errors.New("invalid username or password"))
	}

	if err := s.issueSessionCookie(ctx, ac, member.ID); err != nil {
		return generated.AuthUser{}, models.NewServiceError(models.ErrorCodeInternal, err)
	}
	return toGeneratedAuthUser(*member), nil
}

func (s *service) ChangePassword(ctx context.Context, req generated.ChangePasswordRequest) (generated.ChangePasswordResponse, *models.ServiceError) {
	user, svcErr := s.requireUser(ctx)
	if svcErr != nil {
		return generated.ChangePasswordResponse{}, svcErr
	}
	if user.Role == models.RoleOwner {
		return generated.ChangePasswordResponse{}, models.NewServiceError(models.ErrorCodeForbidden, errors.New("owner password is managed via OWNER_PASSWORD in .env"))
	}
	if err := validatePassword(req.NewPassword); err != nil {
		return generated.ChangePasswordResponse{}, models.NewServiceError(models.ErrorCodeBadUserInput, err)
	}

	storedHash, err := s.repo.GetUserPasswordHash(ctx, user.ID)
	if err != nil {
		return generated.ChangePasswordResponse{}, models.NewServiceError(models.ErrorCodeInternal, err)
	}
	if !verifyPasswordPBKDF2(req.CurrentPassword, storedHash) {
		return generated.ChangePasswordResponse{}, models.NewServiceError(models.ErrorCodeUnauthorized, errors.New("current password is incorrect"))
	}

	newHash, err := hashPasswordPBKDF2(req.NewPassword)
	if err != nil {
		return generated.ChangePasswordResponse{}, models.NewServiceError(models.ErrorCodeInternal, err)
	}
	if err := s.repo.UpdateUserPasswordHash(ctx, user.ID, newHash); err != nil {
		return generated.ChangePasswordResponse{}, models.NewServiceError(models.ErrorCodeInternal, err)
	}
	return generated.ChangePasswordResponse{Updated: true}, nil
}

func (s *service) LogoutSession(ctx context.Context) generated.LogoutResponse {
	ac := models.AuthContextFrom(ctx)
	if ac.RawSessionToken != "" {
		_ = s.repo.DeleteSession(ctx, hashSHA256Hex(ac.RawSessionToken))
	}
	if ac.SetCookie != nil {
		ac.SetCookie(&http.Cookie{
			Name:     SessionCookieName,
			Value:    "",
			Path:     "/",
			HttpOnly: true,
			Secure:   ac.IsHTTPS,
			SameSite: http.SameSiteLaxMode,
			MaxAge:   -1,
		})
	}
	return generated.LogoutResponse{LoggedOut: true}
}

func (s *service) requireUser(ctx context.Context) (*models.SessionUser, *models.ServiceError) {
	ac := models.AuthContextFrom(ctx)
	if ac.User == nil {
		return nil, models.NewServiceError(models.ErrorCodeUnauthorized, errors.New("authentication required"))
	}
	return ac.User, nil
}

func (s *service) issueSessionCookie(ctx context.Context, ac models.RequestAuthContext, userID string) error {
	rawToken, err := randomURLToken(32)
	if err != nil {
		return err
	}
	expiresAt := time.Now().UTC().Add(sessionTTL).Format(time.RFC3339)
	if err := s.repo.CreateSession(ctx, hashSHA256Hex(rawToken), userID, expiresAt); err != nil {
		return err
	}
	if ac.SetCookie != nil {
		ac.SetCookie(&http.Cookie{
			Name:     SessionCookieName,
			Value:    rawToken,
			Path:     "/",
			HttpOnly: true,
			Secure:   ac.IsHTTPS,
			SameSite: http.SameSiteLaxMode,
			MaxAge:   int(sessionTTL.Seconds()),
		})
	}
	return nil
}

func (s *service) ownerLoginEnabled() bool {
	return s.cfg.OwnerUsername != "" && s.cfg.OwnerPassword != ""
}

func validateUsername(u string) error {
	if len(u) < minUsernameLen || len(u) > maxUsernameLen {
		return fmt.Errorf("username must be %d–%d characters", minUsernameLen, maxUsernameLen)
	}
	for i := 0; i < len(u); i++ {
		ch := u[i]
		isAlpha := (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')
		isDigit := ch >= '0' && ch <= '9'
		if !isAlpha && !isDigit && ch != '_' && ch != '-' {
			return errors.New("username may only contain letters, numbers, underscores (_), and hyphens (-)")
		}
	}
	return nil
}

func validatePassword(p string) error {
	n := utf8.RuneCountInString(p)
	if n < minPasswordLen || len(p) > maxPasswordLen {
		return fmt.Errorf("password must be %d–%d characters", minPasswordLen, maxPasswordLen)
	}
	return nil
}

func hashPasswordPBKDF2(password string) (string, error) {
	salt := make([]byte, pbkdf2SaltBytes)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	dk, err := pbkdf2.Key(sha256.New, password, salt, pbkdf2Iterations, pbkdf2KeyBytes)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf(
		"pbkdf2$%d$%s$%s",
		pbkdf2Iterations,
		base64.RawURLEncoding.EncodeToString(salt),
		base64.RawURLEncoding.EncodeToString(dk),
	), nil
}

func mustHashPassword(password string) string {
	h, err := hashPasswordPBKDF2(password)
	if err != nil {
		return ""
	}
	return h
}

func verifyPasswordPBKDF2(password, encoded string) bool {
	parts := strings.Split(encoded, "$")
	if len(parts) != 4 || parts[0] != "pbkdf2" {
		return false
	}
	iter, err := strconv.Atoi(parts[1])
	if err != nil || iter < 1000 {
		return false
	}
	salt, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil || len(salt) == 0 {
		return false
	}
	expected, err := base64.RawURLEncoding.DecodeString(parts[3])
	if err != nil || len(expected) == 0 {
		return false
	}
	dk, err := pbkdf2.Key(sha256.New, password, salt, iter, len(expected))
	if err != nil {
		return false
	}
	return subtle.ConstantTimeCompare(dk, expected) == 1
}

func toGeneratedAuthUser(u models.SessionUser) generated.AuthUser {
	role := generated.Member
	if u.Role == models.RoleOwner {
		role = generated.Owner
	}
	return generated.AuthUser{
		Id:       u.ID,
		Username: u.Username,
		Role:     role,
	}
}

func randomURLToken(numBytes int) (string, error) {
	b := make([]byte, numBytes)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

func hashSHA256Hex(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

func constantTimeStringEqual(a, b string) bool {
	ha := sha256.Sum256([]byte(a))
	hb := sha256.Sum256([]byte(b))
	return subtle.ConstantTimeCompare(ha[:], hb[:]) == 1
}
