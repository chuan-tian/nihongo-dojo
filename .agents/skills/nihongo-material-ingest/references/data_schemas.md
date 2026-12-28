# Nihongo Dojo Canonical Data Schemas

All files reside in `/home/chuantian/projects/nihongo-dojo/data/extracted/` as UTF-8 JSON.

## 1. `slides.json` (`SlideCard[]`)
Each slide or grammar-handout page rendered to `data/slides/<deck_slug>/<slide_or_page>.webp`:
- `id`: string (e.g., `"ppt-int_L36-s01"`, `"pdf-int_自動詞_他動詞-p01"`)
- `lesson`: int | null (`1..50+` or `null` for general kana/numbers/reference handouts)
- `lesson_min`: int (`1..100`, populated by `enrich_search_and_bands.py` for interval-overlap filtering)
- `lesson_max`: int (`1..100`, `lesson_min <= lesson_max`)
- `level`: `"beginner"` | `"intermediate"`
- `category`: `"lesson_ppt"` | `"grammar_handout"` | `"worksheet"`
- `title`: string (e.g., `"Lesson 36 — ～ように、～ (Purpose / Goal)"`)
- `image_path`: string (relative to `data/`, e.g., `"slides/int_L36/slide_01.webp"`)
- `raw_text`: string (full searchable Japanese + romaji/notes text extracted from slide)
- `grammar_tags`: string[] (e.g., `["ように", "ように vs ために", "可能動詞"]`)
- `summary_en`: string (concise English explanation of the slide's grammar/pattern)
- `summary_zh`: string (concise 简体中文 explanation of the slide's grammar/pattern)
- `key_patterns`: string[] (e.g., `["V辞書形 / Vない形 + ように、～"]`)
- `search_hiragana`: string (Janome-derived pure Hiragana reading of title, tags, patterns, and raw_text)
- `search_romaji`: string (canonical Hepburn romaji of `search_hiragana`)
- `source_file`: string (relative path inside `Nihongo/`)
- `page_or_slide`: int

## 2. `vocabulary.json` (`VocabItem[]`)
- `id`: string (e.g., `"v-L26-001"`)
- `lesson`: int (`0` for reference appendices, `1..50+` for numbered lessons)
- `lesson_min`: int (`1..100`, maps appendix items to their textbook level band, e.g., `[1, 25]`, `[26, 35]`, `[36, 50]`)
- `lesson_max`: int (`1..100`, `lesson_min <= lesson_max`)
- `section`: `"main"` | `"kaiwa"` | `"yomimono"` | `"reference"`
- `kana`: string (pure hiragana/katakana reading, e.g., `"まにあいます"`)
- `kanji`: string | null (standard kanji notation if used, e.g., `"間に合います"`, or `null` if kana-only)
- `furigana`: string (bracket notation for ruby rendering, e.g., `"間[ま]に合[あ]います"`)
- `dictionary_form`: string | null (for verbs/adjectives, e.g., `"間に合う"`)
- `romaji`: string (standard Hepburn romaji, e.g., `"maniaimasu"`)
- `pos`: `"verb-1"` | `"verb-2"` | `"verb-3"` | `"i-adj"` | `"na-adj"` | `"noun"` | `"adverb"` | `"expression"` | `"particle"` | `"counter"` | `"pronoun"` | `"conjunction"`
- `transitivity`: `{ "kind": "intransitive" | "transitive", "pair_id": string | null, "pair_word": string | null, "typical_particle": "が" | "を" | "に" } | null`
- `meaning_en`: string (primary direct JP→EN gloss)
- `meaning_zh`: string (primary direct JP→简体中文 gloss)
- `accepted_en`: string[] (lowercase accepted English answers)
- `accepted_zh`: string[] (accepted Chinese answers)
- `particle_hint`: string | null (from textbook brackets, e.g., `"[時間に～]"`)
- `tags`: string[] (skill/topic tags for dynamic focus filtering)
- `example_jp`: string | null (with furigana bracket notation)
- `example_en`: string | null
- `example_zh`: string | null
- `audio_path`: string | null (relative to `data/`, populated in Phase 3)
- `source_file`: string
- `source_page`: int

## 3. `kanji_readings.json` (`Record<string, string>`)
- Generated automatically by `enrich_search_and_bands.py`.
- Maps every Kanji word, grammar term (`"自動詞": "じどうし"`, `"て形": "てけい"`), and slide compound to its canonical Hiragana reading so client-side Japanese and Romaji queries resolve to identical search keys.

## 4. `grammar_questions.json` (`GrammarQuestion[]`)
- `id`: string (e.g., `"gq-L26-0001"`)
- `lesson`: int (`1..50+`)
- `question_type`: `"particle"` | `"verb_form"` | `"vocab_usage"` | `"adjective"` | `"transitivity"` | `"keigo"` | `"conjugation"` | `"grammar_pattern"`
- `prompt_jp`: string (sentence or mini-dialogue with blank, furigana bracket notation)
- `prompt_en`: string
- `prompt_zh`: string
- `options`: string[] (4 distinct choices)
- `correct_index`: int (`0..3`)
- `correct_answer`: string
- `explanation_en`: string
- `explanation_zh`: string
- `tags`: string[]
- `related_slide_ids`: string[] (links directly to `slides.json` cards)
- `source_type`: `"textbook_mondai"` | `"grammar_handout"` | `"ppt_drill"` | `"homework_verified"`
- `source_file`: string

## 5. `readings.json`, `listening_drills.json`, `casual_conversations.json`, `personal_mistakes.json`
- `readings.json`: `lesson_min`, `lesson_max`, `level`, `title_jp/en/zh`, `grammar_focus[]`, `sentences[]` (`jp`, `furigana`, `en`, `zh`, `audio_path`), `key_vocab[]`, `questions[]`, `audio_path`.
- `listening_drills.json`: `lesson`, `track_label`, `drill_type`, `turns[]`, optional `statement_*`, `question_jp`, `options[]`, `correct_index`, `explanation_en/zh`, `audio_path`.
- `casual_conversations.json`: user-neutral speaker badges (`"客"` or `"自分"` for learner turns — never hardcoded personal names), `gender`, `jp`, `furigana`, `en`, `zh`, `textbook_equivalent_jp`, `casual_nuance_en/zh`, `key_phrases[]`, `audio_path`.
