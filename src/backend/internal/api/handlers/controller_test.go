package controller_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"nihongo-dojo/internal/api"
	oapi "nihongo-dojo/internal/api/openapi/generated"
	"nihongo-dojo/internal/config"
	"nihongo-dojo/internal/database"
	"nihongo-dojo/internal/repository"
	"nihongo-dojo/internal/services"
)

func extractCookie(res *http.Response, name string) *http.Cookie {
	for _, c := range res.Cookies() {
		if c.Name == name {
			return c
		}
	}
	return nil
}

func TestUnifiedUsernamePasswordAuthAndIsolation(t *testing.T) {
	tmp := t.TempDir()
	db, err := database.SetupDatabase(context.Background(), filepath.Join(tmp, "test.db"))
	if err != nil {
		t.Fatalf("SetupDatabase: %v", err)
	}
	defer db.Close()

	repo := repository.New(db)
	cfg := config.Config{
		Addr:          ":0",
		DataDir:       "/home/chuantian/projects/nihongo-dojo/data",
		OwnerUsername: "sensei-admin",
		OwnerPassword: "dojo-secret-123",
	}
	svc := services.NewService(cfg, repo)
	srv := api.NewHTTPServer(cfg, svc)
	handler := srv.Handler

	// 1. Anonymous Guest checks
	req := httptest.NewRequest(http.MethodGet, "/api/auth/me", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	var guestStatus oapi.AuthStatusResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &guestStatus)
	if guestStatus.Authenticated {
		t.Fatalf("expected unauthenticated guest")
	}

	req = httptest.NewRequest(http.MethodGet, "/data/extracted/personal_mistakes.json", nil)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 on raw personal_mistakes.json, got %d", rec.Code)
	}

	// 2. Username & Password Sanity Checks (3-64 [a-zA-Z0-9_-], 6-128 password, reserved OWNER_USERNAME)
	badPayloads := []string{
		`{"username":"ab","password":"password123"}`,         // < 3 chars
		`{"username":"ken@dojo!","password":"password123"}`,  // special symbols
		`{"username":"ken_valid","password":"12345"}`,        // password < 6 chars
	}
	for _, p := range badPayloads {
		req = httptest.NewRequest(http.MethodPost, "/api/auth/register", bytes.NewBufferString(p))
		rec = httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 for payload %s, got %d", p, rec.Code)
		}
	}

	// Reserved OWNER_USERNAME cannot be registered by members (case-insensitive)
	req = httptest.NewRequest(http.MethodPost, "/api/auth/register", bytes.NewBufferString(`{"username":"Sensei-Admin","password":"password123"}`))
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusConflict {
		t.Fatalf("expected 409 when registering reserved owner username, got %d", rec.Code)
	}

	// 3. Unified Login: Owner signs in via POST /api/auth/login -> role = "owner"
	req = httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewBufferString(`{"username":"sensei-admin","password":"dojo-secret-123"}`))
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("owner login failed = %d: %s", rec.Code, rec.Body.String())
	}
	ownerCookie := extractCookie(rec.Result(), services.SessionCookieName)
	if ownerCookie == nil || !ownerCookie.HttpOnly {
		t.Fatalf("expected HttpOnly dojo_session cookie")
	}
	var ownerUser oapi.AuthUser
	_ = json.Unmarshal(rec.Body.Bytes(), &ownerUser)
	if ownerUser.Role != oapi.Owner || ownerUser.Username != "sensei-admin" {
		t.Fatalf("unexpected owner user: %+v", ownerUser)
	}

	req = httptest.NewRequest(http.MethodGet, "/api/mistakes", nil)
	req.AddCookie(ownerCookie)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	var ownerMistakes []oapi.PersonalMistake
	_ = json.Unmarshal(rec.Body.Bytes(), &ownerMistakes)
	if len(ownerMistakes) == 0 {
		t.Fatalf("expected owner to see personal mistakes")
	}

	req = httptest.NewRequest(http.MethodPost, "/api/progress", bytes.NewBufferString(`{"item_id":"v-L26-004","item_type":"vocab","correct":true}`))
	req.AddCookie(ownerCookie)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("owner record progress status = %d", rec.Code)
	}

	// 4. Member Registration + Case-Insensitive Uniqueness + Change Password + Isolation
	req = httptest.NewRequest(http.MethodPost, "/api/auth/register", bytes.NewBufferString(`{"username":"Ken_01","password":"secret6"}`))
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("member register status = %d: %s", rec.Code, rec.Body.String())
	}
	friendCookie := extractCookie(rec.Result(), services.SessionCookieName)
	var friendUser oapi.AuthUser
	_ = json.Unmarshal(rec.Body.Bytes(), &friendUser)
	if friendUser.Role != oapi.Member || friendUser.Username != "Ken_01" {
		t.Fatalf("expected member Ken_01, got %+v", friendUser)
	}

	// Duplicate username (different case) rejected with 409 Conflict
	req = httptest.NewRequest(http.MethodPost, "/api/auth/register", bytes.NewBufferString(`{"username":"ken_01","password":"another6"}`))
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusConflict {
		t.Fatalf("expected 409 on duplicate case-insensitive username, got %d", rec.Code)
	}

	// Member sees 0 owner mistakes and isolated progress
	req = httptest.NewRequest(http.MethodGet, "/api/mistakes", nil)
	req.AddCookie(friendCookie)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	var friendMistakes []oapi.PersonalMistake
	_ = json.Unmarshal(rec.Body.Bytes(), &friendMistakes)
	if len(friendMistakes) != 0 {
		t.Fatalf("expected 0 mistakes for member, got %d", len(friendMistakes))
	}

	// Member merges guest progress
	req = httptest.NewRequest(http.MethodPost, "/api/progress/merge", bytes.NewBufferString(`{"progress":[{"item_id":"v-L01-001","item_type":"vocab","bucket":"solid","correct_count":3,"wrong_count":0,"starred":true,"last_seen_at":"2026-12-30T00:00:00Z"}]}`))
	req.AddCookie(friendCookie)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("friend merge failed = %d", rec.Code)
	}

	// Member changes password
	req = httptest.NewRequest(http.MethodPost, "/api/auth/password", bytes.NewBufferString(`{"current_password":"wrong","new_password":"newpassword8"}`))
	req.AddCookie(friendCookie)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 on wrong current password, got %d", rec.Code)
	}

	req = httptest.NewRequest(http.MethodPost, "/api/auth/password", bytes.NewBufferString(`{"current_password":"secret6","new_password":"newpassword8"}`))
	req.AddCookie(friendCookie)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("change password failed = %d: %s", rec.Code, rec.Body.String())
	}

	// Logout and verify old password fails, new password succeeds (case-insensitive username login)
	req = httptest.NewRequest(http.MethodPost, "/api/auth/logout", nil)
	req.AddCookie(friendCookie)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	req = httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewBufferString(`{"username":"ken_01","password":"secret6"}`))
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected old password to fail with 401, got %d", rec.Code)
	}

	req = httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewBufferString(`{"username":"ken_01","password":"newpassword8"}`))
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected new password login to succeed, got %d: %s", rec.Code, rec.Body.String())
	}
}
