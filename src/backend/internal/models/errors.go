package models

import (
	"context"
	"net/http"
)

const (
	ErrorCodeBadUserInput ErrorCode = "BAD_USER_INPUT"
	ErrorCodeUnauthorized ErrorCode = "UNAUTHORIZED"
	ErrorCodeForbidden    ErrorCode = "FORBIDDEN"
	ErrorCodeNotFound     ErrorCode = "NOT_FOUND"
	ErrorCodeConflict     ErrorCode = "CONFLICT"
	ErrorCodeRateLimited  ErrorCode = "RATE_LIMITED"
	ErrorCodeInternal     ErrorCode = "INTERNAL_SERVER_ERROR"

	RoleOwner  = "owner"
	RoleMember = "member"
	OwnerID    = "owner"
)

type ErrorCode string

type authCtxKey struct{}

type ServiceError struct {
	Code ErrorCode
	Err  error
}

type SessionUser struct {
	ID       string
	Username string
	Role     string
}

type RequestAuthContext struct {
	User            *SessionUser
	RawSessionToken string
	ClientIP        string
	IsHTTPS         bool
	SetCookie       func(cookie *http.Cookie)
}

func NewServiceError(code ErrorCode, err error) *ServiceError {
	return &ServiceError{Code: code, Err: err}
}

func WithAuthContext(ctx context.Context, ac RequestAuthContext) context.Context {
	return context.WithValue(ctx, authCtxKey{}, ac)
}

func AuthContextFrom(ctx context.Context) RequestAuthContext {
	if v, ok := ctx.Value(authCtxKey{}).(RequestAuthContext); ok {
		return v
	}
	return RequestAuthContext{}
}
