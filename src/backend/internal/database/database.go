package database

import (
	"context"
	"database/sql"
	_ "embed"
	"fmt"
	"os"
	"path/filepath"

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

var defaultFocusTopics = []DefaultTopic{
	{
		Tag:      "自動詞 vs 他動詞",
		LabelEN:  "Intransitive vs. Transitive (自動詞 / 他動詞)",
		LabelZH:  "自动词 vs 他动词（が / を）",
		DescEN:   "20 verb pairs + が/を & ～ています/～てあります drills from your class handouts.",
		DescZH:   "课堂讲义的20组自他动词配对，专攻 が/を 与 ～ています/～てあります。",
		Pinned:   1,
		Priority: 100,
	},
	{
		Tag:      "ように vs ために",
		LabelEN:  "ように vs. ために (Purpose & Goals)",
		LabelZH:  "ように vs ために（目的与目标）",
		DescEN:   "L36 & L42 slides + Worksheet 42 volitional vs. non-volitional drills.",
		DescZH:   "第36与42课幻灯片及练习纸：意志动词 vs 无意志动词辨析。",
		Pinned:   0,
		Priority: 90,
	},
	{
		Tag:      "尊敬語 vs 謙譲語",
		LabelEN:  "Keigo: 尊敬語 / 謙譲語 / 二重敬語",
		LabelZH:  "敬语：尊敬语、谦让语与二重敬语",
		DescEN:   "L49–L50 Keigo forms and ICLS handout restriction rules.",
		DescZH:   "第49–50课敬语变形与 ICLS 讲义禁止规则。",
		Pinned:   0,
		Priority: 80,
	},
	{
		Tag:      "と・ば・たら",
		LabelEN:  "Conditionals: と・ば・たら・なら",
		LabelZH:  "条件句：と・ば・たら・なら",
		DescEN:   "L23, L25, L35 conditional distinctions & intentional B-clause traps.",
		DescZH:   "第23、25、35课条件句区别及后项意志表达限制。",
		Pinned:   0,
		Priority: 70,
	},
	{
		Tag:      "particles",
		LabelEN:  "Core Particles (は / が / に / で / を / へ)",
		LabelZH:  "核心助词（は / が / に / で / を / へ）",
		DescEN:   "Particle contrast drills sourced from your verified homework & 問題.",
		DescZH:   "精选自手写作业与教材问题的助词对比训练。",
		Pinned:   0,
		Priority: 60,
	},
	{
		Tag:      "受身・使役",
		LabelEN:  "Passive & Causative (受身 / 使役)",
		LabelZH:  "被动态与使役态（受身 / 使役）",
		DescEN:   "L37 Passive & L48 Causative forms and particle markers.",
		DescZH:   "第37课被动态与第48课使役态的变形与助词。",
		Pinned:   0,
		Priority: 50,
	},
}

var defaultUserPrefs = map[string]string{
	"theme":      "matcha",
	"lang":       "en",
	"furigana":   "on",
	"lesson_min": "1",
	"lesson_max": "50",
}

type DefaultTopic struct {
	Tag      string
	LabelEN  string
	LabelZH  string
	DescEN   string
	DescZH   string
	Pinned   int
	Priority int
}

// SchemaSQL exposes the canonical SQLite/D1 DDL for tooling and tests.
func SchemaSQL() string {
	return schemaSQL
}

// DefaultFocusTopics returns a copy of the initial focus topics seeded per user profile.
func DefaultFocusTopics() []DefaultTopic {
	out := make([]DefaultTopic, len(defaultFocusTopics))
	copy(out, defaultFocusTopics)
	return out
}

// DefaultUserPrefs returns the initial UI preferences seeded per user profile.
func DefaultUserPrefs() map[string]string {
	out := make(map[string]string, len(defaultUserPrefs))
	for k, v := range defaultUserPrefs {
		out[k] = v
	}
	return out
}

// SetupDatabase opens the SQLite database in WAL mode and applies the canonical multi-user schema.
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

	return db, nil
}
