package api

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	controller "nihongo-dojo/internal/api/handlers"
	oapi "nihongo-dojo/internal/api/openapi/generated"
	"nihongo-dojo/internal/config"
	"nihongo-dojo/internal/models"
	"nihongo-dojo/internal/services"

	"github.com/gorilla/mux"
)

const (
	readHeaderTimeout  = 5 * time.Second
	mediaCacheControl  = "public, max-age=604800"
	assetCacheControl  = "public, max-age=31536000, immutable"
	noStoreCacheHeader = "no-cache, no-store, must-revalidate"
)

// NewHTTPServer constructs the HTTP server combining the OpenAPI StrictHandler,
// /data/* static media serving (with HTTP Range support), and the PWA SPA handler.
func NewHTTPServer(cfg config.Config, svc services.Service) *http.Server {
	router := mux.NewRouter()

	strictHandler := oapi.NewStrictHandler(
		controller.NewController(svc),
		[]oapi.StrictMiddlewareFunc{AuthStrictMiddleware(svc)},
	)
	oapi.HandlerFromMux(strictHandler, router)

	dataFS := http.StripPrefix("/data/", http.FileServer(http.Dir(cfg.DataDir)))
	router.PathPrefix("/data/").Handler(dataCacheMiddleware(dataFS))

	router.PathPrefix("/").Handler(spaHandler(cfg.WebDir))

	return &http.Server{
		Addr:              cfg.Addr,
		Handler:           corsMiddleware(router),
		ReadHeaderTimeout: readHeaderTimeout,
	}
}

// AuthStrictMiddleware extracts the HttpOnly dojo_session cookie, request origin metadata,
// and cookie-writer callback into context.Context for all OpenAPI operations.
func AuthStrictMiddleware(svc services.Service) oapi.StrictMiddlewareFunc {
	return func(f oapi.StrictHandlerFunc, _ string) oapi.StrictHandlerFunc {
		return func(ctx context.Context, w http.ResponseWriter, r *http.Request, request interface{}) (interface{}, error) {
			var rawTok string
			if c, err := r.Cookie(services.SessionCookieName); err == nil {
				rawTok = c.Value
			}
			isHTTPS := r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
			ac := models.RequestAuthContext{
				User:            svc.AuthenticateSession(ctx, rawTok),
				RawSessionToken: rawTok,
				ClientIP:        extractClientIP(r),
				IsHTTPS:         isHTTPS,
				SetCookie: func(cookie *http.Cookie) {
					http.SetCookie(w, cookie)
				},
			}
			return f(models.WithAuthContext(ctx, ac), w, r, request)
		}
	}
}

func extractClientIP(r *http.Request) string {
	if cfIP := strings.TrimSpace(r.Header.Get("CF-Connecting-IP")); cfIP != "" {
		return cfIP
	}
	if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" {
		parts := strings.Split(xff, ",")
		return strings.TrimSpace(parts[0])
	}
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		return host
	}
	return r.RemoteAddr
}

func corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet")
		origin := r.Header.Get("Origin")
		if origin != "" {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Credentials", "true")
			w.Header().Set("Vary", "Origin")
		}
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func dataCacheMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Personal homework mistakes are strictly role-gated via GET /api/mistakes (owner-only).
		if strings.HasSuffix(r.URL.Path, "personal_mistakes.json") {
			http.Error(w, "Forbidden", http.StatusForbidden)
			return
		}
		if strings.HasSuffix(r.URL.Path, ".mp3") || strings.HasSuffix(r.URL.Path, ".webp") {
			w.Header().Set("Cache-Control", mediaCacheControl)
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		next.ServeHTTP(w, r)
	})
}

func spaHandler(webDir string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if webDir == "" {
			http.NotFound(w, r)
			return
		}
		clean := filepath.Clean(strings.TrimPrefix(r.URL.Path, "/"))
		candidate := filepath.Join(webDir, clean)
		if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
			if strings.HasPrefix(clean, "assets/") {
				w.Header().Set("Cache-Control", assetCacheControl)
			} else {
				w.Header().Set("Cache-Control", noStoreCacheHeader)
			}
			http.ServeFile(w, r, candidate)
			return
		}
		indexPath := filepath.Join(webDir, "index.html")
		if _, err := os.Stat(indexPath); err != nil {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			_ = json.NewEncoder(w).Encode(map[string]string{
				"status": "Nihongo Dojo OpenAPI server running (src/frontend/dist not built yet)",
			})
			return
		}
		w.Header().Set("Cache-Control", noStoreCacheHeader)
		http.ServeFile(w, r, indexPath)
	})
}
