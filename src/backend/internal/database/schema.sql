-- Canonical SQLite schema (100% compatible with both local SQLite WAL and Cloudflare D1)

CREATE TABLE IF NOT EXISTS item_progress (
    item_id TEXT PRIMARY KEY,
    item_type TEXT NOT NULL, -- 'vocab' | 'grammar' | 'listening' | 'reading' | 'casual'
    bucket TEXT NOT NULL DEFAULT 'new', -- 'new' | 'learning' | 'shaky' | 'solid'
    correct_count INTEGER NOT NULL DEFAULT 0,
    wrong_count INTEGER NOT NULL DEFAULT 0,
    starred INTEGER NOT NULL DEFAULT 0,
    last_seen_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_progress_type_bucket ON item_progress(item_type, bucket);

CREATE TABLE IF NOT EXISTS focus_topics (
    tag TEXT PRIMARY KEY,
    label_en TEXT NOT NULL,
    label_zh TEXT NOT NULL,
    description_en TEXT NOT NULL DEFAULT '',
    description_zh TEXT NOT NULL DEFAULT '',
    pinned INTEGER NOT NULL DEFAULT 0,
    priority INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS custom_items (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL DEFAULT 'vocab', -- 'vocab' | 'note'
    lesson INTEGER NOT NULL DEFAULT 0,
    jp TEXT NOT NULL,
    furigana TEXT NOT NULL DEFAULT '',
    romaji TEXT NOT NULL DEFAULT '',
    en TEXT NOT NULL DEFAULT '',
    zh TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    tags_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS translation_overrides (
    target_key TEXT PRIMARY KEY, -- e.g. 'vocab:v-L26-001', 'casual:cc-19:t01', 'grammar:gq-L29-001'
    en TEXT NOT NULL DEFAULT '',
    zh TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS user_prefs (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
