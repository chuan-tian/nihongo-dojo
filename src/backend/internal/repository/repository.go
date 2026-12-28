package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"time"

	"nihongo-dojo/internal/api/openapi/generated"
)

const (
	bucketNew      = "new"
	bucketLearning = "learning"
	bucketShaky    = "shaky"
	bucketSolid    = "solid"
	defaultKind    = "vocab"
)

type Repository interface {
	ListProgress(ctx context.Context, itemType string) ([]generated.ProgressItem, error)
	RecordAttempt(ctx context.Context, itemID, itemType string, correct bool, star *bool) (generated.ProgressItem, error)
	ListFocusTopics(ctx context.Context) ([]generated.FocusTopic, error)
	UpsertFocusTopic(ctx context.Context, topic generated.FocusTopic) (generated.FocusTopic, error)
	PinFocusTopic(ctx context.Context, tag string, pinned bool) error
	ListCustomItems(ctx context.Context) ([]generated.CustomItem, error)
	UpsertCustomItem(ctx context.Context, item generated.CustomItem) (generated.CustomItem, error)
	DeleteCustomItem(ctx context.Context, id string) error
	ListTranslationOverrides(ctx context.Context) (generated.TranslationOverridesMap, error)
	UpsertTranslationOverride(ctx context.Context, ov generated.TranslationOverride) (generated.TranslationOverride, error)
	GetPrefs(ctx context.Context) (generated.PrefsMap, error)
	SetPrefs(ctx context.Context, prefs generated.PrefsMap) error
}

type repository struct {
	db *sql.DB
}

func New(db *sql.DB) Repository {
	return &repository{db: db}
}

func (r *repository) ListProgress(ctx context.Context, itemType string) ([]generated.ProgressItem, error) {
	query := `SELECT item_id, item_type, bucket, correct_count, wrong_count, starred, last_seen_at FROM item_progress`
	var args []any
	if itemType != "" {
		query += ` WHERE item_type = ?`
		args = append(args, itemType)
	}
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]generated.ProgressItem, 0)
	for rows.Next() {
		var p generated.ProgressItem
		var starred int
		if err := rows.Scan(&p.ItemId, &p.ItemType, &p.Bucket, &p.CorrectCount, &p.WrongCount, &starred, &p.LastSeenAt); err != nil {
			return nil, err
		}
		p.Starred = starred == 1
		out = append(out, p)
	}
	return out, rows.Err()
}

func (r *repository) RecordAttempt(ctx context.Context, itemID, itemType string, correct bool, star *bool) (generated.ProgressItem, error) {
	var cur generated.ProgressItem
	var starredInt int
	err := r.db.QueryRowContext(
		ctx,
		`SELECT item_id, item_type, bucket, correct_count, wrong_count, starred, last_seen_at FROM item_progress WHERE item_id = ?`,
		itemID,
	).Scan(&cur.ItemId, &cur.ItemType, &cur.Bucket, &cur.CorrectCount, &cur.WrongCount, &starredInt, &cur.LastSeenAt)

	if err == sql.ErrNoRows {
		cur = generated.ProgressItem{ItemId: itemID, ItemType: itemType, Bucket: bucketNew}
	} else if err != nil {
		return cur, err
	} else {
		cur.Starred = starredInt == 1
	}

	if star != nil {
		cur.Starred = *star
	} else if correct {
		cur.CorrectCount++
		switch {
		case cur.Bucket == bucketShaky:
			cur.Bucket = bucketLearning
		case cur.CorrectCount >= 3 && cur.CorrectCount > cur.WrongCount:
			cur.Bucket = bucketSolid
		default:
			cur.Bucket = bucketLearning
		}
	} else {
		cur.WrongCount++
		cur.Bucket = bucketShaky
	}
	cur.LastSeenAt = time.Now().UTC().Format(time.RFC3339)

	_, err = r.db.ExecContext(
		ctx,
		`INSERT INTO item_progress(item_id, item_type, bucket, correct_count, wrong_count, starred, last_seen_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(item_id) DO UPDATE SET
		   item_type=excluded.item_type,
		   bucket=excluded.bucket,
		   correct_count=excluded.correct_count,
		   wrong_count=excluded.wrong_count,
		   starred=excluded.starred,
		   last_seen_at=excluded.last_seen_at`,
		cur.ItemId, cur.ItemType, cur.Bucket, cur.CorrectCount, cur.WrongCount, boolToInt(cur.Starred), cur.LastSeenAt,
	)
	return cur, err
}

func (r *repository) ListFocusTopics(ctx context.Context) ([]generated.FocusTopic, error) {
	rows, err := r.db.QueryContext(
		ctx,
		`SELECT tag, label_en, label_zh, description_en, description_zh, pinned, priority, updated_at
		 FROM focus_topics ORDER BY pinned DESC, priority DESC, tag ASC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]generated.FocusTopic, 0)
	for rows.Next() {
		var t generated.FocusTopic
		var pinned int
		if err := rows.Scan(&t.Tag, &t.LabelEn, &t.LabelZh, &t.DescriptionEn, &t.DescriptionZh, &pinned, &t.Priority, &t.UpdatedAt); err != nil {
			return nil, err
		}
		t.Pinned = pinned == 1
		out = append(out, t)
	}
	return out, rows.Err()
}

func (r *repository) UpsertFocusTopic(ctx context.Context, t generated.FocusTopic) (generated.FocusTopic, error) {
	t.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	_, err := r.db.ExecContext(
		ctx,
		`INSERT INTO focus_topics(tag, label_en, label_zh, description_en, description_zh, pinned, priority, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(tag) DO UPDATE SET
		   label_en=excluded.label_en,
		   label_zh=excluded.label_zh,
		   description_en=excluded.description_en,
		   description_zh=excluded.description_zh,
		   pinned=excluded.pinned,
		   priority=excluded.priority,
		   updated_at=excluded.updated_at`,
		t.Tag, t.LabelEn, t.LabelZh, t.DescriptionEn, t.DescriptionZh, boolToInt(t.Pinned), t.Priority, t.UpdatedAt,
	)
	return t, err
}

func (r *repository) PinFocusTopic(ctx context.Context, tag string, pinned bool) error {
	now := time.Now().UTC().Format(time.RFC3339)
	_, err := r.db.ExecContext(ctx, `UPDATE focus_topics SET pinned = ?, updated_at = ? WHERE tag = ?`, boolToInt(pinned), now, tag)
	return err
}

func (r *repository) ListCustomItems(ctx context.Context) ([]generated.CustomItem, error) {
	rows, err := r.db.QueryContext(
		ctx,
		`SELECT id, kind, lesson, jp, furigana, romaji, en, zh, notes, tags_json, created_at
		 FROM custom_items ORDER BY created_at DESC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]generated.CustomItem, 0)
	for rows.Next() {
		var c generated.CustomItem
		var tagsJSON string
		if err := rows.Scan(&c.Id, &c.Kind, &c.Lesson, &c.Jp, &c.Furigana, &c.Romaji, &c.En, &c.Zh, &c.Notes, &tagsJSON, &c.CreatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(tagsJSON), &c.Tags)
		if c.Tags == nil {
			c.Tags = []string{}
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func (r *repository) UpsertCustomItem(ctx context.Context, item generated.CustomItem) (generated.CustomItem, error) {
	if item.Id == "" {
		item.Id = fmt.Sprintf("custom-%d", time.Now().UnixMilli())
	}
	if item.Kind == "" {
		item.Kind = defaultKind
	}
	if item.Tags == nil {
		item.Tags = []string{}
	}
	if item.CreatedAt == "" {
		item.CreatedAt = time.Now().UTC().Format(time.RFC3339)
	}
	tagsBytes, _ := json.Marshal(item.Tags)
	_, err := r.db.ExecContext(
		ctx,
		`INSERT INTO custom_items(id, kind, lesson, jp, furigana, romaji, en, zh, notes, tags_json, created_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET
		   kind=excluded.kind, lesson=excluded.lesson, jp=excluded.jp, furigana=excluded.furigana,
		   romaji=excluded.romaji, en=excluded.en, zh=excluded.zh, notes=excluded.notes, tags_json=excluded.tags_json`,
		item.Id, item.Kind, item.Lesson, item.Jp, item.Furigana, item.Romaji, item.En, item.Zh, item.Notes, string(tagsBytes), item.CreatedAt,
	)
	return item, err
}

func (r *repository) DeleteCustomItem(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, `DELETE FROM custom_items WHERE id = ?`, id)
	return err
}

func (r *repository) ListTranslationOverrides(ctx context.Context) (generated.TranslationOverridesMap, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT target_key, en, zh, updated_at FROM translation_overrides`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make(generated.TranslationOverridesMap)
	for rows.Next() {
		var ov generated.TranslationOverride
		if err := rows.Scan(&ov.TargetKey, &ov.En, &ov.Zh, &ov.UpdatedAt); err != nil {
			return nil, err
		}
		out[ov.TargetKey] = ov
	}
	return out, rows.Err()
}

func (r *repository) UpsertTranslationOverride(ctx context.Context, ov generated.TranslationOverride) (generated.TranslationOverride, error) {
	ov.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	_, err := r.db.ExecContext(
		ctx,
		`INSERT INTO translation_overrides(target_key, en, zh, updated_at) VALUES(?, ?, ?, ?)
		 ON CONFLICT(target_key) DO UPDATE SET en=excluded.en, zh=excluded.zh, updated_at=excluded.updated_at`,
		ov.TargetKey, ov.En, ov.Zh, ov.UpdatedAt,
	)
	return ov, err
}

func (r *repository) GetPrefs(ctx context.Context) (generated.PrefsMap, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT key, value FROM user_prefs`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make(generated.PrefsMap)
	for rows.Next() {
		var k, v string
		if err := rows.Scan(&k, &v); err != nil {
			return nil, err
		}
		out[k] = v
	}
	return out, rows.Err()
}

func (r *repository) SetPrefs(ctx context.Context, prefs generated.PrefsMap) error {
	for k, v := range prefs {
		if _, err := r.db.ExecContext(ctx, `INSERT INTO user_prefs(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, k, v); err != nil {
			return err
		}
	}
	return nil
}

func boolToInt(v bool) int {
	if v {
		return 1
	}
	return 0
}
