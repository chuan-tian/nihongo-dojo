package services

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"nihongo-dojo/internal/api/openapi/generated"
	"nihongo-dojo/internal/config"
	"nihongo-dojo/internal/models"
	"nihongo-dojo/internal/repository"
)

const (
	geminiGenerateEndpoint = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key="
	geminiHTTPTimeout      = 20 * time.Second
	maxMatchedSlides       = 4
	maxMatchedVocab        = 5
	minMatchScore          = 3
)

var (
	searchPunctReplacer = strings.NewReplacer(
		"?", " ", "？", " ", "!", " ", "！", " ", ",", " ", "、", " ", "。", " ",
		"「", " ", "」", " ", "『", " ", "』", " ", "\"", " ", "'", " ", "(", " ", ")", " ",
		"vs", " ", "VS", " ", "・", " ", "/", " ",
	)

	hepburnRomajiReplacer = strings.NewReplacer(
		"mb", "nb",
		"mp", "np",
		"mm", "nm",
	)

	searchStopWords = map[string]bool{
		"what": true, "is": true, "the": true, "difference": true, "between": true,
		"how": true, "do": true, "i": true, "use": true, "when": true, "to": true,
		"in": true, "japanese": true, "have": true, "learnt": true, "learned": true,
		"about": true, "mean": true, "meaning": true, "of": true, "and": true, "or": true,
		"怎么用": true, "什么意思": true, "区别": true, "学过吗": true,
	}
)

type Service interface {
	GetHealth(ctx context.Context) generated.HealthResponse
	ListProgress(ctx context.Context, itemType *string) ([]generated.ProgressItem, *models.ServiceError)
	RecordProgress(ctx context.Context, req generated.RecordProgressRequest) (generated.ProgressItem, *models.ServiceError)
	ListFocusTopics(ctx context.Context) ([]generated.FocusTopic, *models.ServiceError)
	UpsertFocusTopic(ctx context.Context, req generated.UpsertFocusTopicRequest) (generated.FocusTopic, *models.ServiceError)
	PinFocusTopic(ctx context.Context, req generated.PinFocusTopicRequest) ([]generated.FocusTopic, *models.ServiceError)
	ListCustomItems(ctx context.Context) ([]generated.CustomItem, *models.ServiceError)
	UpsertCustomItem(ctx context.Context, req generated.UpsertCustomItemRequest) (generated.CustomItem, *models.ServiceError)
	DeleteCustomItem(ctx context.Context, id string) *models.ServiceError
	ListTranslations(ctx context.Context) (generated.TranslationOverridesMap, *models.ServiceError)
	UpsertTranslation(ctx context.Context, req generated.UpsertTranslationRequest) (generated.TranslationOverride, *models.ServiceError)
	GetPrefs(ctx context.Context) (generated.PrefsMap, *models.ServiceError)
	SetPrefs(ctx context.Context, prefs generated.PrefsMap) (generated.PrefsMap, *models.ServiceError)
	AskSenseiChat(ctx context.Context, req generated.ChatRequest) (generated.ChatResponse, *models.ServiceError)
}

type service struct {
	cfg       config.Config
	repo      repository.Repository
	slides    []generated.SlideIndexItem
	vocab     []generated.VocabIndexItem
	geminiKey string
}

type scoredSlide struct {
	item  generated.SlideIndexItem
	score int
}

type scoredVocab struct {
	item  generated.VocabIndexItem
	score int
}

type geminiPart struct {
	Text string `json:"text"`
}

type geminiContent struct {
	Parts []geminiPart `json:"parts"`
}

type geminiCandidate struct {
	Content geminiContent `json:"content"`
}

type geminiResponse struct {
	Candidates []geminiCandidate `json:"candidates"`
}

func NewService(cfg config.Config, repo repository.Repository) Service {
	s := &service{
		cfg:       cfg,
		repo:      repo,
		geminiKey: strings.TrimSpace(cfg.GeminiKey),
	}
	s.loadSyllabusIndex()
	return s
}

func (s *service) loadSyllabusIndex() {
	slidesPath := filepath.Join(s.cfg.DataDir, "extracted", "slides.json")
	if b, err := os.ReadFile(slidesPath); err == nil {
		_ = json.Unmarshal(b, &s.slides)
	}
	vocabPath := filepath.Join(s.cfg.DataDir, "extracted", "vocabulary.json")
	if b, err := os.ReadFile(vocabPath); err == nil {
		_ = json.Unmarshal(b, &s.vocab)
	}
}

func (s *service) GetHealth(_ context.Context) generated.HealthResponse {
	return generated.HealthResponse{
		Ok:            true,
		SlidesIndexed: len(s.slides),
		VocabIndexed:  len(s.vocab),
		GeminiEnabled: s.geminiKey != "",
	}
}

func (s *service) ListProgress(ctx context.Context, itemType *string) ([]generated.ProgressItem, *models.ServiceError) {
	filter := strings.TrimSpace(derefOrDefault(itemType, ""))
	items, err := s.repo.ListProgress(ctx, filter)
	if err != nil {
		return nil, models.NewServiceError(models.ErrorCodeInternal, err)
	}
	return items, nil
}

func (s *service) RecordProgress(ctx context.Context, req generated.RecordProgressRequest) (generated.ProgressItem, *models.ServiceError) {
	itemID := strings.TrimSpace(req.ItemId)
	if itemID == "" {
		return generated.ProgressItem{}, models.NewServiceError(models.ErrorCodeBadUserInput, errors.New("item_id is required"))
	}
	itemType := strings.TrimSpace(derefOrDefault(req.ItemType, "vocab"))
	if itemType == "" {
		itemType = "vocab"
	}
	correct := req.Correct != nil && *req.Correct
	item, err := s.repo.RecordAttempt(ctx, itemID, itemType, correct, req.Starred)
	if err != nil {
		return generated.ProgressItem{}, models.NewServiceError(models.ErrorCodeInternal, err)
	}
	return item, nil
}

func (s *service) ListFocusTopics(ctx context.Context) ([]generated.FocusTopic, *models.ServiceError) {
	topics, err := s.repo.ListFocusTopics(ctx)
	if err != nil {
		return nil, models.NewServiceError(models.ErrorCodeInternal, err)
	}
	return topics, nil
}

func (s *service) UpsertFocusTopic(ctx context.Context, req generated.UpsertFocusTopicRequest) (generated.FocusTopic, *models.ServiceError) {
	tag := strings.TrimSpace(req.Tag)
	if tag == "" {
		return generated.FocusTopic{}, models.NewServiceError(models.ErrorCodeBadUserInput, errors.New("tag is required"))
	}
	topic := generated.FocusTopic{
		Tag:           tag,
		LabelEn:       derefOrDefault(req.LabelEn, tag),
		LabelZh:       derefOrDefault(req.LabelZh, tag),
		DescriptionEn: derefOrDefault(req.DescriptionEn, ""),
		DescriptionZh: derefOrDefault(req.DescriptionZh, ""),
		Priority:      50,
	}
	if req.Pinned != nil {
		topic.Pinned = *req.Pinned
	}
	if req.Priority != nil {
		topic.Priority = *req.Priority
	}
	saved, err := s.repo.UpsertFocusTopic(ctx, topic)
	if err != nil {
		return generated.FocusTopic{}, models.NewServiceError(models.ErrorCodeInternal, err)
	}
	return saved, nil
}

func (s *service) PinFocusTopic(ctx context.Context, req generated.PinFocusTopicRequest) ([]generated.FocusTopic, *models.ServiceError) {
	tag := strings.TrimSpace(req.Tag)
	if tag == "" {
		return nil, models.NewServiceError(models.ErrorCodeBadUserInput, errors.New("tag is required"))
	}
	if err := s.repo.PinFocusTopic(ctx, tag, req.Pinned); err != nil {
		return nil, models.NewServiceError(models.ErrorCodeInternal, err)
	}
	topics, err := s.repo.ListFocusTopics(ctx)
	if err != nil {
		return nil, models.NewServiceError(models.ErrorCodeInternal, err)
	}
	return topics, nil
}

func (s *service) ListCustomItems(ctx context.Context) ([]generated.CustomItem, *models.ServiceError) {
	items, err := s.repo.ListCustomItems(ctx)
	if err != nil {
		return nil, models.NewServiceError(models.ErrorCodeInternal, err)
	}
	return items, nil
}

func (s *service) UpsertCustomItem(ctx context.Context, req generated.UpsertCustomItemRequest) (generated.CustomItem, *models.ServiceError) {
	jp := strings.TrimSpace(req.Jp)
	if jp == "" {
		return generated.CustomItem{}, models.NewServiceError(models.ErrorCodeBadUserInput, errors.New("jp text is required"))
	}
	item := generated.CustomItem{
		Id:        derefOrDefault(req.Id, ""),
		Kind:      derefOrDefault(req.Kind, "vocab"),
		Jp:        jp,
		Furigana:  derefOrDefault(req.Furigana, ""),
		Romaji:    derefOrDefault(req.Romaji, ""),
		En:        derefOrDefault(req.En, ""),
		Zh:        derefOrDefault(req.Zh, ""),
		Notes:     derefOrDefault(req.Notes, ""),
		CreatedAt: derefOrDefault(req.CreatedAt, ""),
	}
	if req.Lesson != nil {
		item.Lesson = *req.Lesson
	}
	if req.Tags != nil {
		item.Tags = *req.Tags
	}
	saved, err := s.repo.UpsertCustomItem(ctx, item)
	if err != nil {
		return generated.CustomItem{}, models.NewServiceError(models.ErrorCodeInternal, err)
	}
	return saved, nil
}

func (s *service) DeleteCustomItem(ctx context.Context, id string) *models.ServiceError {
	if err := s.repo.DeleteCustomItem(ctx, id); err != nil {
		return models.NewServiceError(models.ErrorCodeInternal, err)
	}
	return nil
}

func (s *service) ListTranslations(ctx context.Context) (generated.TranslationOverridesMap, *models.ServiceError) {
	ovs, err := s.repo.ListTranslationOverrides(ctx)
	if err != nil {
		return nil, models.NewServiceError(models.ErrorCodeInternal, err)
	}
	return ovs, nil
}

func (s *service) UpsertTranslation(ctx context.Context, req generated.UpsertTranslationRequest) (generated.TranslationOverride, *models.ServiceError) {
	targetKey := strings.TrimSpace(req.TargetKey)
	if targetKey == "" {
		return generated.TranslationOverride{}, models.NewServiceError(models.ErrorCodeBadUserInput, errors.New("target_key is required"))
	}
	ov := generated.TranslationOverride{
		TargetKey: targetKey,
		En:        derefOrDefault(req.En, ""),
		Zh:        derefOrDefault(req.Zh, ""),
	}
	saved, err := s.repo.UpsertTranslationOverride(ctx, ov)
	if err != nil {
		return generated.TranslationOverride{}, models.NewServiceError(models.ErrorCodeInternal, err)
	}
	return saved, nil
}

func (s *service) GetPrefs(ctx context.Context) (generated.PrefsMap, *models.ServiceError) {
	prefs, err := s.repo.GetPrefs(ctx)
	if err != nil {
		return nil, models.NewServiceError(models.ErrorCodeInternal, err)
	}
	return prefs, nil
}

func (s *service) SetPrefs(ctx context.Context, prefs generated.PrefsMap) (generated.PrefsMap, *models.ServiceError) {
	if prefs == nil {
		return nil, models.NewServiceError(models.ErrorCodeBadUserInput, errors.New("prefs payload is required"))
	}
	if err := s.repo.SetPrefs(ctx, prefs); err != nil {
		return nil, models.NewServiceError(models.ErrorCodeInternal, err)
	}
	all, err := s.repo.GetPrefs(ctx)
	if err != nil {
		return nil, models.NewServiceError(models.ErrorCodeInternal, err)
	}
	return all, nil
}

func (s *service) AskSenseiChat(ctx context.Context, req generated.ChatRequest) (generated.ChatResponse, *models.ServiceError) {
	question := strings.TrimSpace(req.Question)
	if question == "" {
		return generated.ChatResponse{}, models.NewServiceError(models.ErrorCodeBadUserInput, errors.New("question is required"))
	}
	lang := "en"
	if req.Lang != nil && *req.Lang == generated.Zh {
		lang = "zh"
	}

	slides, vocab := s.searchSyllabus(question)
	lessonSet := map[int]bool{}
	for _, sl := range slides {
		if sl.Lesson != nil && *sl.Lesson > 0 {
			lessonSet[*sl.Lesson] = true
		}
	}
	for _, v := range vocab {
		if v.Lesson > 0 {
			lessonSet[v.Lesson] = true
		}
	}
	lessons := make([]int, 0, len(lessonSet))
	for l := range lessonSet {
		lessons = append(lessons, l)
	}
	sort.Ints(lessons)
	found := len(slides) > 0 || len(vocab) > 0

	if s.geminiKey != "" {
		if aiText, err := s.callGeminiFreeTier(ctx, question, lang, found, lessons, slides, vocab); err == nil && aiText != "" {
			return generated.ChatResponse{
				FoundInSyllabus: found,
				Lessons:         lessons,
				Answer:          aiText,
				Source:          generated.GeminiFreeTier,
				MatchedSlides:   slides,
				MatchedVocab:    vocab,
			}, nil
		}
	}

	return generated.ChatResponse{
		FoundInSyllabus: found,
		Lessons:         lessons,
		Answer:          formatLocalSyllabusAnswer(lang, found, slides, vocab),
		Source:          generated.LocalSyllabusRag,
		MatchedSlides:   slides,
		MatchedVocab:    vocab,
	}, nil
}

func formatLocalSyllabusAnswer(lang string, found bool, slides []generated.SlideIndexItem, vocab []generated.VocabIndexItem) string {
	if !found {
		if lang == "zh" {
			return "你目前在 L1–L50 课堂资料中还没有学过这个语法或词汇。（如需免费 AI 讲解未学过的内容，可在 `.env` 中配置免费的 Google AI Studio `GEMINI_API_KEY`——不绑卡 100% 免费。）"
		}
		return "You haven't learnt this in your L1–L50 class materials yet. (To have the mini-chatbot teach unlearnt grammar for $0, add a free Google AI Studio `GEMINI_API_KEY` with no billing attached in `.env`.)"
	}

	var sb strings.Builder
	if lang == "zh" {
		sb.WriteString("已在你的 L1–L50 课堂资料中找到相关内容：\n\n")
		for _, sl := range slides {
			sb.WriteString(fmt.Sprintf("• **%s**：%s\n", sl.Title, sl.SummaryZh))
		}
		if len(vocab) > 0 {
			sb.WriteString("\n相关词汇：\n")
			for _, v := range vocab {
				surf := v.Kana
				if v.Kanji != nil && *v.Kanji != "" {
					surf = fmt.Sprintf("%s（%s）", *v.Kanji, v.Kana)
				}
				sb.WriteString(fmt.Sprintf("• L%d %s — %s\n", v.Lesson, surf, v.MeaningZh))
			}
		}
		return sb.String()
	}

	sb.WriteString("Found in your L1–L50 class materials:\n\n")
	for _, sl := range slides {
		sb.WriteString(fmt.Sprintf("• **%s**: %s\n", sl.Title, sl.SummaryEn))
	}
	if len(vocab) > 0 {
		sb.WriteString("\nMatching vocabulary:\n")
		for _, v := range vocab {
			surf := v.Kana
			if v.Kanji != nil && *v.Kanji != "" {
				surf = fmt.Sprintf("%s (%s)", *v.Kanji, v.Kana)
			}
			sb.WriteString(fmt.Sprintf("• L%d %s — %s\n", v.Lesson, surf, v.MeaningEn))
		}
	}
	return sb.String()
}

func extractSearchTerms(q string) []string {
	raw := strings.Fields(strings.ToLower(searchPunctReplacer.Replace(q)))
	out := make([]string, 0, len(raw))
	for _, tok := range raw {
		if len([]rune(tok)) >= 2 && !searchStopWords[tok] {
			norm := normalizeHepburnRomaji(tok)
			out = append(out, norm)
			if norm != tok {
				out = append(out, tok)
			}
		}
	}
	if len(out) == 0 && strings.TrimSpace(q) != "" {
		out = append(out, normalizeHepburnRomaji(strings.ToLower(strings.TrimSpace(q))))
	}
	return out
}

func normalizeHepburnRomaji(s string) string {
	return hepburnRomajiReplacer.Replace(s)
}

func (s *service) searchSyllabus(query string) ([]generated.SlideIndexItem, []generated.VocabIndexItem) {
	terms := extractSearchTerms(query)
	qLower := strings.ToLower(strings.TrimSpace(query))

	var sMatches []scoredSlide
	for _, sl := range s.slides {
		sHira := derefOrDefault(sl.SearchHiragana, "")
		sRomaji := strings.ToLower(derefOrDefault(sl.SearchRomaji, ""))
		hay := strings.ToLower(sl.Title + " " + strings.Join(sl.GrammarTags, " ") + " " + strings.Join(sl.KeyPatterns, " ") + " " + sl.SummaryEn + " " + sl.SummaryZh + " " + sl.RawText + " " + sHira + " " + sRomaji)
		score := 0
		if qLower != "" && strings.Contains(hay, qLower) {
			score += 10
		}
		for _, t := range terms {
			for _, tag := range sl.GrammarTags {
				if strings.Contains(strings.ToLower(tag), t) {
					score += 6
				}
			}
			if strings.Contains(strings.ToLower(sl.Title), t) {
				score += 4
			}
			if (sHira != "" && strings.Contains(sHira, t)) || (sRomaji != "" && strings.Contains(sRomaji, t)) {
				score += 5
			}
			if strings.Contains(strings.ToLower(sl.RawText), t) {
				score += 3
			}
			if strings.Contains(hay, t) {
				score += 1
			}
		}
		if score >= minMatchScore {
			sMatches = append(sMatches, scoredSlide{item: sl, score: score})
		}
	}
	sort.Slice(sMatches, func(i, j int) bool { return sMatches[i].score > sMatches[j].score })
	topSlides := make([]generated.SlideIndexItem, 0, maxMatchedSlides)
	for i := 0; i < len(sMatches) && i < maxMatchedSlides; i++ {
		topSlides = append(topSlides, sMatches[i].item)
	}

	var vMatches []scoredVocab
	for _, v := range s.vocab {
		kanji := derefOrDefault(v.Kanji, "")
		romajiClean := normalizeHepburnRomaji(strings.ReplaceAll(strings.ToLower(v.Romaji), " ", ""))
		score := 0
		for _, t := range terms {
			if strings.ToLower(v.Kana) == t || strings.ToLower(kanji) == t || romajiClean == t {
				score += 10
			} else if strings.Contains(strings.ToLower(v.Kana), t) || strings.Contains(strings.ToLower(kanji), t) || strings.Contains(romajiClean, t) || strings.Contains(strings.ToLower(v.MeaningEn), t) || strings.Contains(strings.ToLower(v.MeaningZh), t) {
				score += 3
			}
		}
		if score >= minMatchScore {
			vMatches = append(vMatches, scoredVocab{item: v, score: score})
		}
	}
	sort.Slice(vMatches, func(i, j int) bool { return vMatches[i].score > vMatches[j].score })
	topVocab := make([]generated.VocabIndexItem, 0, maxMatchedVocab)
	for i := 0; i < len(vMatches) && i < maxMatchedVocab; i++ {
		topVocab = append(topVocab, vMatches[i].item)
	}
	return topSlides, topVocab
}

func (s *service) callGeminiFreeTier(
	ctx context.Context,
	question, lang string,
	found bool,
	lessons []int,
	slides []generated.SlideIndexItem,
	vocab []generated.VocabIndexItem,
) (string, error) {
	var ctxBuf strings.Builder
	ctxBuf.WriteString("You are a friendly Japanese tutor (Sensei) for a learner who has completed Minna no Nihongo Lessons 1–50.\n")
	if lang == "zh" {
		ctxBuf.WriteString("Reply in clear, encouraging Simplified Chinese (简体中文) with Japanese examples.\n")
	} else {
		ctxBuf.WriteString("Reply in clear, encouraging English with Japanese examples.\n")
	}
	if found {
		ctxBuf.WriteString(fmt.Sprintf("The learner's L1–L50 class materials matched Lessons %v. Cite those exact lesson numbers and align with the class slides below:\n", lessons))
		for _, sl := range slides {
			ctxBuf.WriteString(fmt.Sprintf("- %s: %s | Patterns: %s\n", sl.Title, sl.SummaryEn, strings.Join(sl.KeyPatterns, "; ")))
		}
		for _, v := range vocab {
			ctxBuf.WriteString(fmt.Sprintf("- Vocab L%d: %s (%s) = %s / %s\n", v.Lesson, v.Kana, v.Romaji, v.MeaningEn, v.MeaningZh))
		}
	} else {
		ctxBuf.WriteString("This topic was NOT found in the learner's L1–L50 class materials. Start by clearly stating they haven't learnt it in L1–L50 yet, then teach it clearly and concisely with 2 simple examples.\n")
	}
	ctxBuf.WriteString("\nLearner's question: " + question)

	payload := map[string]any{
		"contents": []map[string]any{
			{"parts": []map[string]string{{"text": ctxBuf.String()}}},
		},
	}
	bodyBytes, _ := json.Marshal(payload)

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, geminiGenerateEndpoint+s.geminiKey, bytes.NewReader(bodyBytes))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{Timeout: geminiHTTPTimeout}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("gemini status %d", resp.StatusCode)
	}
	raw, _ := io.ReadAll(resp.Body)
	var parsed geminiResponse
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return "", err
	}
	if len(parsed.Candidates) > 0 && len(parsed.Candidates[0].Content.Parts) > 0 {
		return strings.TrimSpace(parsed.Candidates[0].Content.Parts[0].Text), nil
	}
	return "", fmt.Errorf("empty gemini response")
}

func derefOrDefault(ptr *string, fallback string) string {
	if ptr == nil {
		return fallback
	}
	return *ptr
}
