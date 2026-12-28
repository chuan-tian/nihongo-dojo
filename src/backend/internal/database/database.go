package database

import (
	"context"
	"database/sql"
	_ "embed"
	"fmt"
	"os"
	"path/filepath"
	"time"

	_ "modernc.org/sqlite"
)

//go:embed schema.sql
var schemaSQL string

var sqlitePragmas = []string{
	"PRAGMA journal_mode=WAL;",
	"PRAGMA synchronous=NORMAL;",
	"PRAGMA busy_timeout=5000;",
	"PRAGMA foreign_keys=ON;",
}

var defaultFocusTopics = []defaultTopic{
	{
		tag:      "自動詞 vs 他動詞",
		labelEN:  "Intransitive vs. Transitive (自動詞 / 他動詞)",
		labelZH:  "自动词 vs 他动词（が / を）",
		descEN:   "20 verb pairs + が/を & ～ています/～てあります drills from your class handouts.",
		descZH:   "课堂讲义的20组自他动词配对，专攻 が/を 与 ～ています/～てあります。",
		pinned:   1,
		priority: 100,
	},
	{
		tag:      "ように vs ために",
		labelEN:  "ように vs. ために (Purpose & Goals)",
		labelZH:  "ように vs ために（目的与目标）",
		descEN:   "L36 & L42 slides + Worksheet 42 volitional vs. non-volitional drills.",
		descZH:   "第36与42课幻灯片及练习纸：意志动词 vs 无意志动词辨析。",
		pinned:   0,
		priority: 90,
	},
	{
		tag:      "尊敬語 vs 謙譲語",
		labelEN:  "Keigo: 尊敬語 / 謙譲語 / 二重敬語",
		labelZH:  "敬语：尊敬语、谦让语与二重敬语",
		descEN:   "L49–L50 Keigo forms and ICLS handout restriction rules.",
		descZH:   "第49–50课敬语变形与 ICLS 讲义禁止规则。",
		pinned:   0,
		priority: 80,
	},
	{
		tag:      "と・ば・たら",
		labelEN:  "Conditionals: と・ば・たら・なら",
		labelZH:  "条件句：と・ば・たら・なら",
		descEN:   "L23, L25, L35 conditional distinctions & intentional B-clause traps.",
		descZH:   "第23、25、35课条件句区别及后项意志表达限制。",
		pinned:   0,
		priority: 70,
	},
	{
		tag:      "particles",
		labelEN:  "Core Particles (は / が / に / で / を / へ)",
		labelZH:  "核心助词（は / が / に / で / を / へ）",
		descEN:   "Particle contrast drills sourced from your verified homework & 問題.",
		descZH:   "精选自手写作业与教材问题的助词对比训练。",
		pinned:   0,
		priority: 60,
	},
	{
		tag:      "受身・使役",
		labelEN:  "Passive & Causative (受身 / 使役)",
		labelZH:  "被动态与使役态（受身 / 使役）",
		descEN:   "L37 Passive & L48 Causative forms and particle markers.",
		descZH:   "第37课被动态与第48课使役态的变形与助词。",
		pinned:   0,
		priority: 50,
	},
}

var defaultUserPrefs = map[string]string{
	"theme":      "matcha",
	"lang":       "en",
	"furigana":   "on",
	"lesson_min": "1",
	"lesson_max": "50",
}

type defaultTopic struct {
	tag      string
	labelEN  string
	labelZH  string
	descEN   string
	descZH   string
	pinned   int
	priority int
}

// SchemaSQL exposes the canonical SQLite/D1 DDL for tooling and tests.
func SchemaSQL() string {
	return schemaSQL
}

// SetupDatabase opens the SQLite database in WAL mode, applies schema migrations,
// and seeds default focus topics and UI preferences when initializing a fresh DB.
func SetupDatabase(ctx context.Context, dbPath string) (*sql.DB, error) {
	if err := os.MkdirAll(filepath.Dir(dbPath), 0o755); err != nil {
		return nil, fmt.Errorf("create database dir: %w", err)
	}

	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return nil, fmt.Errorf("open sqlite database: %w", err)
	}
	db.SetMaxOpenConns(1)

	for _, p := range sqlitePragmas {
		if _, err := db.ExecContext(ctx, p); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("exec %s: %w", p, err)
		}
	}

	if err := db.PingContext(ctx); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("ping sqlite database: %w", err)
	}

	if _, err := db.ExecContext(ctx, schemaSQL); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("apply database schema: %w", err)
	}

	if err := seedDefaults(ctx, db); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("seed database defaults: %w", err)
	}

	return db, nil
}

func seedDefaults(ctx context.Context, db *sql.DB) error {
	var count int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM focus_topics`).Scan(&count); err != nil {
		return err
	}
	if count == 0 {
		now := time.Now().UTC().Format(time.RFC3339)
		for _, t := range defaultFocusTopics {
			_, err := db.ExecContext(
				ctx,
				`INSERT INTO focus_topics(tag, label_en, label_zh, description_en, description_zh, pinned, priority, updated_at)
				 VALUES(?, ?, ?, ?, ?, ?, ?, ?)`,
				t.tag, t.labelEN, t.labelZH, t.descEN, t.descZH, t.pinned, t.priority, now,
			)
			if err != nil {
				return err
			}
		}
	}

	for k, v := range defaultUserPrefs {
		if _, err := db.ExecContext(ctx, `INSERT OR IGNORE INTO user_prefs(key, value) VALUES(?, ?)`, k, v); err != nil {
			return err
		}
	}
	return nil
}
