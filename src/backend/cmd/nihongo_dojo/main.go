package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os/signal"
	"syscall"
	"time"

	"nihongo-dojo/internal/api"
	"nihongo-dojo/internal/config"
	"nihongo-dojo/internal/database"
	"nihongo-dojo/internal/repository"
	"nihongo-dojo/internal/services"
)

const shutdownTimeout = 5 * time.Second

func main() {
	cfg := config.Load()

	db, err := database.SetupDatabase(context.Background(), cfg.DBPath)
	if err != nil {
		log.Fatalf("failed to setup SQLite database: %v", err)
	}
	defer db.Close()

	repo := repository.New(db)
	svc := services.NewService(cfg, repo)
	srv := api.NewHTTPServer(cfg, svc)

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	go func() {
		log.Printf("nihongo_dojo listening on http://localhost%s (data=%s, web=%s, db=%s)", cfg.Addr, cfg.DataDir, cfg.WebDir, cfg.DBPath)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("unable to start server: %v", err)
		}
	}()

	<-ctx.Done()
	log.Println("shutting down server...")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Fatalf("unable to gracefully shutdown: %v", err)
	}
}
