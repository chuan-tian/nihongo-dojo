package api

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	controller "nihongo-dojo/internal/api/handlers"
	oapi "nihongo-dojo/internal/api/openapi/generated"
	"nihongo-dojo/internal/config"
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

	strictHandler := oapi.NewStrictHandler(controller.NewController(svc), nil)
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

func corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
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
