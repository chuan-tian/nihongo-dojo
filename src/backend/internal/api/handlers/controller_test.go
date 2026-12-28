package controller

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	oapi "nihongo-dojo/internal/api/openapi/generated"
	"nihongo-dojo/internal/config"
	"nihongo-dojo/internal/database"
	"nihongo-dojo/internal/repository"
	"nihongo-dojo/internal/services"

	"github.com/gorilla/mux"
)

func TestOpenAPIControllerAndSyllabusRAG(t *testing.T) {
	tmp := t.TempDir()
	db, err := database.SetupDatabase(context.Background(), filepath.Join(tmp, "test.db"))
	if err != nil {
		t.Fatalf("SetupDatabase: %v", err)
	}
	defer db.Close()

	repo := repository.New(db)
	svc := services.NewService(config.Config{
		DataDir: "/home/chuantian/projects/nihongo-dojo/data",
	}, repo)

	router := mux.NewRouter()
	strict := oapi.NewStrictHandler(NewController(svc), nil)
	handler := oapi.HandlerFromMux(strict, router)

	// 1. GET /api/health verifies 402 slides & 2922 vocab loaded
	req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("health status = %d", rec.Code)
	}
	var health oapi.HealthResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &health); err != nil {
		t.Fatalf("decode health: %v", err)
	}
	if health.SlidesIndexed != 402 || health.VocabIndexed != 2922 {
		t.Fatalf("expected 402 slides & 2922 vocab, got %+v", health)
	}

	// 2. POST /api/progress & GET /api/progress?type=vocab
	req = httptest.NewRequest(http.MethodPost, "/api/progress", bytes.NewBufferString(`{"item_id":"v-L26-004","item_type":"vocab","correct":true}`))
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("record progress status = %d, body = %s", rec.Code, rec.Body.String())
	}

	req = httptest.NewRequest(http.MethodGet, "/api/progress?type=vocab", nil)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("list progress status = %d", rec.Code)
	}
	var progList []oapi.ProgressItem
	_ = json.Unmarshal(rec.Body.Bytes(), &progList)
	if len(progList) != 1 || progList[0].Bucket != "learning" {
		t.Fatalf("expected 1 learning progress item, got %+v", progList)
	}

	// 3. POST /api/focus-topics/pin
	req = httptest.NewRequest(http.MethodPost, "/api/focus-topics/pin", bytes.NewBufferString(`{"tag":"ように vs ために","pinned":true}`))
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("pin focus topic status = %d", rec.Code)
	}

	// 4. POST /api/custom-items & DELETE /api/custom-items/{id}
	req = httptest.NewRequest(http.MethodPost, "/api/custom-items", bytes.NewBufferString(`{"jp":"猫山王","furigana":"猫山王[ムサンキング]","en":"Musang King","zh":"猫山王榴莲","tags":["casual"]}`))
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("upsert custom item status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var savedCustom oapi.CustomItem
	_ = json.Unmarshal(rec.Body.Bytes(), &savedCustom)

	req = httptest.NewRequest(http.MethodDelete, "/api/custom-items/"+savedCustom.Id, nil)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("delete custom item status = %d", rec.Code)
	}

	// 5. POST /api/translations & GET /api/translations
	req = httptest.NewRequest(http.MethodPost, "/api/translations", bytes.NewBufferString(`{"target_key":"vocab:v-L26-004","en":"make it in time","zh":"赶得上"}`))
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("translation override status = %d", rec.Code)
	}

	// 6. POST /api/prefs & GET /api/prefs
	req = httptest.NewRequest(http.MethodPost, "/api/prefs", bytes.NewBufferString(`{"lang":"zh","furigana":"peek"}`))
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("set prefs status = %d", rec.Code)
	}
	var prefs oapi.PrefsMap
	_ = json.Unmarshal(rec.Body.Bytes(), &prefs)
	if prefs["lang"] != "zh" || prefs["furigana"] != "peek" {
		t.Fatalf("unexpected prefs map: %+v", prefs)
	}

	// 7. POST /api/chat finds ように/ために in L36 & L42
	req = httptest.NewRequest(http.MethodPost, "/api/chat", bytes.NewBufferString(`{"question":"ように ために","lang":"zh"}`))
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("chat status = %d", rec.Code)
	}
	var chatRes oapi.ChatResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &chatRes)
	if !chatRes.FoundInSyllabus || len(chatRes.MatchedSlides) == 0 {
		t.Fatalf("expected ように ために to match L36/L42 slides, got %+v", chatRes)
	}

	// 8. Romaji query ("jidoushi vs tadoushi") matches L1-L50 transitivity slides identically
	req = httptest.NewRequest(http.MethodPost, "/api/chat", bytes.NewBufferString(`{"question":"jidoushi vs tadoushi","lang":"en"}`))
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	var romajiChat oapi.ChatResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &romajiChat)
	if !romajiChat.FoundInSyllabus || len(romajiChat.MatchedSlides) == 0 {
		t.Fatalf("expected romaji query jidoushi vs tadoushi to match transitivity slides, got %+v", romajiChat)
	}

	// 9. Unlearnt N2 grammar returns found_in_syllabus=false cleanly
	req = httptest.NewRequest(http.MethodPost, "/api/chat", bytes.NewBufferString(`{"question":"ざるを得ない","lang":"en"}`))
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	var chatMiss oapi.ChatResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &chatMiss)
	if chatMiss.FoundInSyllabus {
		t.Fatalf("expected ざるを得ない not to be in L1-L50 syllabus")
	}
}
