package config

import (
	"flag"
	"os"
	"strings"
)

const (
	defaultAddrValue    = ":8787"
	defaultDataDirValue = "./data"
	defaultWebDirValue  = "./src/frontend/dist"
	defaultDBPathValue  = "./data/nihongo.db"
)

type Config struct {
	Addr          string
	DataDir       string
	WebDir        string
	DBPath        string
	GeminiKey     string
	OwnerUsername string
	OwnerPassword string
}

func Load() Config {
	defaultAddr := envOrDefault("SERVER_ADDR", defaultAddrValue)
	defaultData := envOrDefault("DATA_DIR", defaultDataDirValue)
	defaultWeb := envOrDefault("WEB_DIR", defaultWebDirValue)
	defaultDB := envOrDefault("DB_PATH", defaultDBPathValue)

	addr := flag.String("addr", defaultAddr, "HTTP listen address")
	dataDir := flag.String("data", defaultData, "Path to data directory (extracted/, slides/, audio/)")
	webDir := flag.String("web", defaultWeb, "Path to built src/frontend/dist directory")
	dbPath := flag.String("db", defaultDB, "Path to SQLite database file")
	flag.Parse()

	return Config{
		Addr:          *addr,
		DataDir:       *dataDir,
		WebDir:        *webDir,
		DBPath:        *dbPath,
		GeminiKey:     strings.TrimSpace(os.Getenv("GEMINI_API_KEY")),
		OwnerUsername: strings.TrimSpace(os.Getenv("OWNER_USERNAME")),
		OwnerPassword: os.Getenv("OWNER_PASSWORD"),
	}
}

func envOrDefault(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}
