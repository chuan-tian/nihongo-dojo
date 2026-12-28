---
name: nihongo-material-ingest
description: >-
  Use this skill whenever the user adds new Japanese learning materials (PPTX slides,
  PDF textbooks, grammar handouts, worksheets, or marked homework/exam answer photos)
  to /mnt/c/Users/chuantian/Documents/Nihongo or asks to run/repeat Phases 1 to 3
  (material extraction, content authoring, 3-layer validation, and neural MP3 audio baking)
  for the Nihongo Dojo learning platform at /home/chuantian/projects/nihongo-dojo.
---

# Nihongo Dojo Material Ingestion & Audio Pipeline (Phases 1–3)

This skill orchestrates repeatable, delta-only execution of **Phases 1, 2, and 3** for the Nihongo Dojo platform in `/home/chuantian/projects/nihongo-dojo`.

## Key Paths

- **Source Learning Materials**: `/mnt/c/Users/chuantian/Documents/Nihongo/` (including `Answer/` / `Answers/` subfolders for marked homework/test photos)
- **Project Root (`src/` OpenAPI Layout)**: `/home/chuantian/projects/nihongo-dojo` (`src/backend/`, `src/frontend/`, `data/`)
- **Python Environment**: `/home/chuantian/projects/nihongo-dojo/.venv/bin/python`
- **Shared Skill Library**: [common.py](./scripts/common.py) (shared paths, furigana regexes, lesson-band rules, kana/romaji helpers)
- **Extracted Data & Phonetic Index**: `/home/chuantian/projects/nihongo-dojo/data/extracted/` (`slides.json`, `vocabulary.json`, `kanji_readings.json`, `grammar_questions.json`, `listening_drills.json`, `readings.json`, `casual_conversations.json`, `personal_mistakes.json`) and `data/manifest.json`
- **Rendered Slide WebP Images**: `/home/chuantian/projects/nihongo-dojo/data/slides/`
- **Baked Neural Audio MP3s**: `/home/chuantian/projects/nihongo-dojo/data/audio/`

## Step-by-Step Procedure

### Step 0: Delta Scan (Never Re-Do Unchanged Files)
1. Run [scan_delta.py](./scripts/scan_delta.py) using `.venv/bin/python`:
   `/home/chuantian/projects/nihongo-dojo/.venv/bin/python /home/chuantian/projects/nihongo-dojo/.agents/skills/nihongo-material-ingest/scripts/scan_delta.py`
2. Inspect the reported `added` and `modified` files (including any new homework/revision/test answer photos). Only process delta files unless `--full` is explicitly requested.

### Step 1 (Phase 1): Pixel-Perfect Slide Rendering, Extraction & Phonetic Indexing
1. Read [data_schemas.md](./references/data_schemas.md) for strict target JSON schemas.
2. Export new/updated `.pptx` slide decks and `.pdf` grammar handouts into crisp `1920px` `.webp` slide cards in `data/slides/` via [export_slides.py](./scripts/export_slides.py):
   - Drives installed Microsoft PowerPoint (`POWERPNT.EXE`) directly via non-interactive PowerShell (`stdin=subprocess.DEVNULL`, `$app.AutomationSecurity = 3`, preserving native slide aspect ratio) for 100% pixel-identical `.pptx` renders, with `PyMuPDF` (`200 DPI`) for PDF handouts and `Pillow` fallback on Linux-only hosts.
3. Extract slide text, vocabulary entries (Kanji, Kana, Romaji, Furigana markup, Lesson #, POS/verb group, transitivity pair link, direct English + 简体中文 meanings + accepted synonyms), grammar handouts, textbook `問題`, and teacher-verified homework/mistakes into `data/extracted/`.
4. Run [enrich_search_and_bands.py](./scripts/enrich_search_and_bands.py) (also invoked automatically at the end of [extract_materials.py](./scripts/extract_materials.py); run standalone whenever `vocabulary.json` or `slides.json` is edited directly):
   - Populates `[lesson_min, lesson_max]` bands on every vocabulary item and slide card so the top-bar filter (`All L1–L50`, `Beginner L1–L25`, `Intermediate L26–L50`, `Upper Int L36–L50`) works with zero cross-level leakage.
   - Generates `Janome` phonetic search fields (`search_hiragana`, `search_romaji`) on all slides and updates `data/extracted/kanji_readings.json` so Japanese and Romaji queries return 100% identical results.

### Step 2 (Phase 2): Graded Reading, Listening (`聴解`) & Casual Conversation Authoring
1. For newly added lessons or grammar topics, expand `readings.json`, `listening_drills.json`, and `casual_conversations.json` following [data_schemas.md](./references/data_schemas.md).
2. Keep speaker badges and app text user-neutral (`"客"` for customer turns, `"自分"` for learner/friend turns — never hardcode a personal user name) so labels can repoint dynamically to logged-in users in the future.
3. Ensure every casual dialogue turn includes speaker persona, English + 简体中文 translation, and a **Textbook Japanese vs. Real Street Japanese** side-by-side breakdown.

### Step 3 (Mandatory 3-Layer Data Validation)
Before baking audio or updating the live server, execute all 3 layers in [validation_checklist.md](./references/validation_checklist.md):
1. **Layer 1 (Deterministic)**: Run [validate_data.py](./scripts/validate_data.py) (`Pydantic` schema check + `[lesson_min, lesson_max]` bounds + `kanji_readings.json` check + `Janome` kanji/furigana reading verification + unambiguous 4-option distractor check).
2. **Layer 2 (Source Visual Cross-Check)**: Cross-compare extracted items and rendered slides against source pages/slides via multimodal `read_file` inspection and fix any discrepancy.
3. **Layer 3 (Independent Linguistic Audit)**: Run an independent review pass checking native Japanese naturalness, register (`Keigo` vs `タメ口`), lesson vocabulary bounds, and English/简体中文 accuracy. Append results to `data/extracted/validation_report.md`.

### Step 4 (Phase 3): Hash-Cached Neural Audio Baking & Live Refresh
1. Run [bake_audio.py](./scripts/bake_audio.py) to synthesize **only missing or text-changed** `.mp3` files (`VOICEVOX` + `edge-tts`, with kanji reading overrides and `400ms` multi-speaker pauses) and verify 100% of `.mp3` files pass `ffprobe`.
2. Commit updated source hashes to `data/manifest.json` (`scan_delta.py --commit`).
3. Note on live deployment: `./data:/app/data` is bind-mounted into the `nihongo-dojo` Docker container (restart `docker compose restart nihongo-dojo` or rebuild via `bash /home/chuantian/projects/nihongo-dojo/scripts/build_wsl.sh` if Go backend syllabus index `slides.json`/`vocabulary.json` changed so in-memory `/api/chat` reloads the new lessons).
4. Always present the validation summary and ask the user for confirmation via `ask_question`.
