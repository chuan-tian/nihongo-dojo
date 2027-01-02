package repository

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"nihongo-dojo/internal/api/openapi/generated"
	"nihongo-dojo/internal/database"
	"nihongo-dojo/internal/models"
)

const (
	bucketNew      = "new"
	bucketLearning = "learning"
	bucketShaky    = "shaky"
	bucketSolid    = "solid"
	defaultKind    = "vocab"
)

var bucketRank = map[string]int{
	bucketNew:      0,
	bucketShaky:    1,
	bucketLearning: 2,
	bucketSolid:    3,
}

type Repository interface {
	UpsertOwnerUser(ctx context.Context, username string) (models.SessionUser, error)
	CreateMemberUser(ctx context.Context, username, passwordHash string) (models.SessionUser, bool, error)
	GetMemberCredentials(ctx context.Context, usernameLower string) (*models.SessionUser, string, error)
	GetUserPasswordHash(ctx context.Context, userID string) (string, error)
	UpdateUserPasswordHash(ctx context.Context, userID, passwordHash string) error
	CreateSession(ctx context.Context, tokenHash, userID, expiresAt string) error
	GetUserBySession(ctx context.Context, tokenHash, nowISO, newExpiresAt string) (*models.SessionUser, error)
	DeleteSession(ctx context.Context, tokenHash string) error
	EnsureUserDefaults(ctx context.Context, userID string) error

	ListProgress(ctx context.Context, userID, itemType string) ([]generated.ProgressItem, error)
	RecordAttempt(ctx context.Context, userID, itemID, itemType string, correct bool, star *bool) (generated.ProgressItem, error)
	MergeGuestProgress(ctx context.Context, userID string, req generated.MergeProgressRequest) error
	ListFocusTopics(ctx context.Context, userID string) ([]generated.FocusTopic, error)
	UpsertFocusTopic(ctx context.Context, userID string, topic generated.FocusTopic) (generated.FocusTopic, error)
	PinFocusTopic(ctx context.Context, userID, tag string, pinned bool) error
	ListCustomItems(ctx context.Context, userID string) ([]generated.CustomItem, error)
	UpsertCustomItem(ctx context.Context, userID string, item generated.CustomItem) (generated.CustomItem, error)
	DeleteCustomItem(ctx context.Context, userID, id string) error
	ListTranslationOverrides(ctx context.Context, userID string) (generated.TranslationOverridesMap, error)
	UpsertTranslationOverride(ctx context.Context, userID string, ov generated.TranslationOverride) (generated.TranslationOverride, error)
	GetPrefs(ctx context.Context, userID string) (generated.PrefsMap, error)
	SetPrefs(ctx context.Context, userID string, prefs generated.PrefsMap) error
}

type repository struct {
	db *sql.DB
}

func New(db *sql.DB) Repository {
	return &repository{db: db}
}

func (r *repository) UpsertOwnerUser(ctx context.Context, username string) (models.SessionUser, error) {
	now := nowRFC3339()
	user := models.SessionUser{
		ID:       models.OwnerID,
		Username: username,
		Role:     models.RoleOwner,
	}
	_, err := r.db.ExecContext(
		ctx,
		`INSERT INTO users(id, username, username_lower, password_hash, role, created_at, updated_at)
		 VALUES(?, ?, ?, '', ?, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET
		   username=excluded.username,
		   username_lower=excluded.username_lower,
		   role=excluded.role,
		   updated_at=excluded.updated_at`,
		user.ID, user.Username, strings.ToLower(user.Username), user.Role, now, now,
	)
	if err != nil {
		return user, err
	}
	return user, r.EnsureUserDefaults(ctx, user.ID)
}

func (r *repository) CreateMemberUser(ctx context.Context, username, passwordHash string) (models.SessionUser, bool, error) {
	lower := strings.ToLower(username)
	var exists int
	err := r.db.QueryRowContext(ctx, `SELECT 1 FROM users WHERE username_lower = ?`, lower).Scan(&exists)
	if err == nil {
		return models.SessionUser{}, true, nil
	}
	if err != sql.ErrNoRows {
		return models.SessionUser{}, false, err
	}

	now := nowRFC3339()
	user := models.SessionUser{
		ID:       newMemberID(),
		Username: username,
		Role:     models.RoleMember,
	}
	_, err = r.db.ExecContext(
		ctx,
		`INSERT INTO users(id, username, username_lower, password_hash, role, created_at, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?)`,
		user.ID, user.Username, lower, passwordHash, user.Role, now, now,
	)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return models.SessionUser{}, true, nil
		}
		return models.SessionUser{}, false, err
	}
	if err := r.EnsureUserDefaults(ctx, user.ID); err != nil {
		return user, false, err
	}
	return user, false, nil
}

func (r *repository) GetMemberCredentials(ctx context.Context, usernameLower string) (*models.SessionUser, string, error) {
	var u models.SessionUser
	var pwHash string
	err := r.db.QueryRowContext(
		ctx,
		`SELECT id, username, role, password_hash FROM users WHERE role = ? AND username_lower = ?`,
		models.RoleMember, usernameLower,
	).Scan(&u.ID, &u.Username, &u.Role, &pwHash)
	if err == sql.ErrNoRows {
		return nil, "", nil
	}
	if err != nil {
		return nil, "", err
	}
	return &u, pwHash, nil
}

func (r *repository) GetUserPasswordHash(ctx context.Context, userID string) (string, error) {
	var pwHash string
	err := r.db.QueryRowContext(ctx, `SELECT password_hash FROM users WHERE id = ?`, userID).Scan(&pwHash)
	return pwHash, err
}

func (r *repository) UpdateUserPasswordHash(ctx context.Context, userID, passwordHash string) error {
	_, err := r.db.ExecContext(
		ctx,
		`UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`,
		passwordHash, nowRFC3339(), userID,
	)
	return err
}

func (r *repository) CreateSession(ctx context.Context, tokenHash, userID, expiresAt string) error {
	_, err := r.db.ExecContext(
		ctx,
		`INSERT INTO sessions(token_hash, user_id, expires_at, created_at) VALUES(?, ?, ?, ?)`,
		tokenHash, userID, expiresAt, nowRFC3339(),
	)
	return err
}

func (r *repository) GetUserBySession(ctx context.Context, tokenHash, nowISO, newExpiresAt string) (*models.SessionUser, error) {
	var u models.SessionUser
	var expiresAt string
	err := r.db.QueryRowContext(
		ctx,
		`SELECT u.id, u.username, u.role, s.expires_at
		 FROM sessions s
		 JOIN users u ON u.id = s.user_id
		 WHERE s.token_hash = ?`,
		tokenHash,
	).Scan(&u.ID, &u.Username, &u.Role, &expiresAt)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if expiresAt <= nowISO {
		_, _ = r.db.ExecContext(ctx, `DELETE FROM sessions WHERE token_hash = ?`, tokenHash)
		return nil, nil
	}
	_, _ = r.db.ExecContext(ctx, `UPDATE sessions SET expires_at = ? WHERE token_hash = ?`, newExpiresAt, tokenHash)
	return &u, nil
}

func (r *repository) DeleteSession(ctx context.Context, tokenHash string) error {
	_, err := r.db.ExecContext(ctx, `DELETE FROM sessions WHERE token_hash = ?`, tokenHash)
	return err
}

func (r *repository) EnsureUserDefaults(ctx context.Context, userID string) error {
	var count int
	if err := r.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM focus_topics WHERE user_id = ?`, userID).Scan(&count); err != nil {
		return err
	}
	if count == 0 {
		now := nowRFC3339()
		for _, t := range database.DefaultFocusTopics() {
			_, err := r.db.ExecContext(
				ctx,
				`INSERT OR IGNORE INTO focus_topics(user_id, tag, label_en, label_zh, description_en, description_zh, pinned, priority, updated_at)
				 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				userID, t.Tag, t.LabelEN, t.LabelZH, t.DescEN, t.DescZH, t.Pinned, t.Priority, now,
			)
			if err != nil {
				return err
			}
		}
	}
	for k, v := range database.DefaultUserPrefs() {
		if _, err := r.db.ExecContext(ctx, `INSERT OR IGNORE INTO user_prefs(user_id, key, value) VALUES(?, ?, ?)`, userID, k, v); err != nil {
			return err
		}
	}
	return nil
}

func (r *repository) ListProgress(ctx context.Context, userID, itemType string) ([]generated.ProgressItem, error) {
	query := `SELECT item_id, item_type, bucket, correct_count, wrong_count, starred, last_seen_at FROM item_progress WHERE user_id = ?`
	args := []any{userID}
	if itemType != "" {
		query += ` AND item_type = ?`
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

func (r *repository) RecordAttempt(ctx context.Context, userID, itemID, itemType string, correct bool, star *bool) (generated.ProgressItem, error) {
	var cur generated.ProgressItem
	var starredInt int
	err := r.db.QueryRowContext(
		ctx,
		`SELECT item_id, item_type, bucket, correct_count, wrong_count, starred, last_seen_at
		 FROM item_progress WHERE user_id = ? AND item_id = ?`,
		userID, itemID,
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
	cur.LastSeenAt = nowRFC3339()

	err = r.upsertProgressRow(ctx, userID, cur)
	return cur, err
}

func (r *repository) MergeGuestProgress(ctx context.Context, userID string, req generated.MergeProgressRequest) error {
	if err := r.EnsureUserDefaults(ctx, userID); err != nil {
		return err
	}
	if req.Progress != nil {
		for _, gp := range *req.Progress {
			if gp.ItemId == "" {
				continue
			}
			var existing generated.ProgressItem
			var starInt int
			err := r.db.QueryRowContext(
				ctx,
				`SELECT item_id, item_type, bucket, correct_count, wrong_count, starred, last_seen_at
				 FROM item_progress WHERE user_id = ? AND item_id = ?`,
				userID, gp.ItemId,
			).Scan(&existing.ItemId, &existing.ItemType, &existing.Bucket, &existing.CorrectCount, &existing.WrongCount, &starInt, &existing.LastSeenAt)
			if err == nil {
				gp.CorrectCount += existing.CorrectCount
				gp.WrongCount += existing.WrongCount
				gp.Starred = gp.Starred || (starInt == 1)
				if bucketRank[existing.Bucket] > bucketRank[gp.Bucket] {
					gp.Bucket = existing.Bucket
				}
				if existing.LastSeenAt > gp.LastSeenAt {
					gp.LastSeenAt = existing.LastSeenAt
				}
			} else if err != sql.ErrNoRows {
				return err
			}
			if gp.ItemType == "" {
				gp.ItemType = defaultKind
			}
			if gp.Bucket == "" {
				gp.Bucket = bucketLearning
			}
			if gp.LastSeenAt == "" {
				gp.LastSeenAt = nowRFC3339()
			}
			if err := r.upsertProgressRow(ctx, userID, gp); err != nil {
				return err
			}
		}
	}
	if req.CustomItems != nil {
		for _, ci := range *req.CustomItems {
			if ci.Jp == "" {
				continue
			}
			item := generated.CustomItem{
				Id:        derefStr(ci.Id),
				Kind:      derefStr(ci.Kind),
				Jp:        ci.Jp,
				Furigana:  derefStr(ci.Furigana),
				Romaji:    derefStr(ci.Romaji),
				En:        derefStr(ci.En),
				Zh:        derefStr(ci.Zh),
				Notes:     derefStr(ci.Notes),
				CreatedAt: derefStr(ci.CreatedAt),
			}
			if ci.Lesson != nil {
				item.Lesson = *ci.Lesson
			}
			if ci.Tags != nil {
				item.Tags = *ci.Tags
			}
			if _, err := r.UpsertCustomItem(ctx, userID, item); err != nil {
				return err
			}
		}
	}
	if req.Translations != nil {
		for _, ov := range *req.Translations {
			if ov.TargetKey == "" {
				continue
			}
			if _, err := r.UpsertTranslationOverride(ctx, userID, ov); err != nil {
				return err
			}
		}
	}
	if req.PinnedTags != nil {
		for _, tag := range *req.PinnedTags {
			if err := r.PinFocusTopic(ctx, userID, tag, true); err != nil {
				return err
			}
		}
	}
	if req.Prefs != nil {
		if err := r.SetPrefs(ctx, userID, *req.Prefs); err != nil {
			return err
		}
	}
	return nil
}

func (r *repository) ListFocusTopics(ctx context.Context, userID string) ([]generated.FocusTopic, error) {
	if err := r.EnsureUserDefaults(ctx, userID); err != nil {
		return nil, err
	}
	rows, err := r.db.QueryContext(
		ctx,
		`SELECT tag, label_en, label_zh, description_en, description_zh, pinned, priority, updated_at
		 FROM focus_topics WHERE user_id = ? ORDER BY pinned DESC, priority DESC, tag ASC`,
		userID,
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

func (r *repository) UpsertFocusTopic(ctx context.Context, userID string, t generated.FocusTopic) (generated.FocusTopic, error) {
	t.UpdatedAt = nowRFC3339()
	_, err := r.db.ExecContext(
		ctx,
		`INSERT INTO focus_topics(user_id, tag, label_en, label_zh, description_en, description_zh, pinned, priority, updated_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(user_id, tag) DO UPDATE SET
		   label_en=excluded.label_en,
		   label_zh=excluded.label_zh,
		   description_en=excluded.description_en,
		   description_zh=excluded.description_zh,
		   pinned=excluded.pinned,
		   priority=excluded.priority,
		   updated_at=excluded.updated_at`,
		userID, t.Tag, t.LabelEn, t.LabelZh, t.DescriptionEn, t.DescriptionZh, boolToInt(t.Pinned), t.Priority, t.UpdatedAt,
	)
	return t, err
}

func (r *repository) PinFocusTopic(ctx context.Context, userID, tag string, pinned bool) error {
	_, err := r.db.ExecContext(
		ctx,
		`UPDATE focus_topics SET pinned = ?, updated_at = ? WHERE user_id = ? AND tag = ?`,
		boolToInt(pinned), nowRFC3339(), userID, tag,
	)
	return err
}

func (r *repository) ListCustomItems(ctx context.Context, userID string) ([]generated.CustomItem, error) {
	rows, err := r.db.QueryContext(
		ctx,
		`SELECT id, kind, lesson, jp, furigana, romaji, en, zh, notes, tags_json, created_at
		 FROM custom_items WHERE user_id = ? ORDER BY created_at DESC`,
		userID,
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

func (r *repository) UpsertCustomItem(ctx context.Context, userID string, item generated.CustomItem) (generated.CustomItem, error) {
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
		item.CreatedAt = nowRFC3339()
	}
	tagsBytes, _ := json.Marshal(item.Tags)
	_, err := r.db.ExecContext(
		ctx,
		`INSERT INTO custom_items(user_id, id, kind, lesson, jp, furigana, romaji, en, zh, notes, tags_json, created_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(user_id, id) DO UPDATE SET
		   kind=excluded.kind, lesson=excluded.lesson, jp=excluded.jp, furigana=excluded.furigana,
		   romaji=excluded.romaji, en=excluded.en, zh=excluded.zh, notes=excluded.notes, tags_json=excluded.tags_json`,
		userID, item.Id, item.Kind, item.Lesson, item.Jp, item.Furigana, item.Romaji, item.En, item.Zh, item.Notes, string(tagsBytes), item.CreatedAt,
	)
	return item, err
}

func (r *repository) DeleteCustomItem(ctx context.Context, userID, id string) error {
	_, err := r.db.ExecContext(ctx, `DELETE FROM custom_items WHERE user_id = ? AND id = ?`, userID, id)
	return err
}

func (r *repository) ListTranslationOverrides(ctx context.Context, userID string) (generated.TranslationOverridesMap, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT target_key, en, zh, updated_at FROM translation_overrides WHERE user_id = ?`, userID)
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

func (r *repository) UpsertTranslationOverride(ctx context.Context, userID string, ov generated.TranslationOverride) (generated.TranslationOverride, error) {
	ov.UpdatedAt = nowRFC3339()
	_, err := r.db.ExecContext(
		ctx,
		`INSERT INTO translation_overrides(user_id, target_key, en, zh, updated_at) VALUES(?, ?, ?, ?, ?)
		 ON CONFLICT(user_id, target_key) DO UPDATE SET en=excluded.en, zh=excluded.zh, updated_at=excluded.updated_at`,
		userID, ov.TargetKey, ov.En, ov.Zh, ov.UpdatedAt,
	)
	return ov, err
}

func (r *repository) GetPrefs(ctx context.Context, userID string) (generated.PrefsMap, error) {
	if err := r.EnsureUserDefaults(ctx, userID); err != nil {
		return nil, err
	}
	rows, err := r.db.QueryContext(ctx, `SELECT key, value FROM user_prefs WHERE user_id = ?`, userID)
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

func (r *repository) SetPrefs(ctx context.Context, userID string, prefs generated.PrefsMap) error {
	for k, v := range prefs {
		if _, err := r.db.ExecContext(
			ctx,
			`INSERT INTO user_prefs(user_id, key, value) VALUES(?, ?, ?)
			 ON CONFLICT(user_id, key) DO UPDATE SET value=excluded.value`,
			userID, k, v,
		); err != nil {
			return err
		}
	}
	return nil
}

func (r *repository) upsertProgressRow(ctx context.Context, userID string, p generated.ProgressItem) error {
	_, err := r.db.ExecContext(
		ctx,
		`INSERT INTO item_progress(user_id, item_id, item_type, bucket, correct_count, wrong_count, starred, last_seen_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(user_id, item_id) DO UPDATE SET
		   item_type=excluded.item_type,
		   bucket=excluded.bucket,
		   correct_count=excluded.correct_count,
		   wrong_count=excluded.wrong_count,
		   starred=excluded.starred,
		   last_seen_at=excluded.last_seen_at`,
		userID, p.ItemId, p.ItemType, p.Bucket, p.CorrectCount, p.WrongCount, boolToInt(p.Starred), p.LastSeenAt,
	)
	return err
}

func newMemberID() string {
	b := make([]byte, 12)
	_, _ = rand.Read(b)
	return "u-" + hex.EncodeToString(b)
}

func nowRFC3339() string {
	return time.Now().UTC().Format(time.RFC3339)
}

func derefStr(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

func boolToInt(v bool) int {
	if v {
		return 1
	}
	return 0
}
