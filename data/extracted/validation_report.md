# Milestone 1 — Extraction & 3-Layer Validation Report

**Date**: 2026-12-21  
**Workspace**: `/home/chuantian/projects/nihongo-dojo`  
**Source Corpus Tracked**: `441` files SHA-256 hashed in `data/manifest.json` (`58` PPT/slide files, `45` textbook/handout PDFs, `138` homework PDFs, `200` handwritten answer photos).

## 1. Extracted Dataset Summary (`data/extracted/`)

| Dataset File | Item Count | `L1–L50` Coverage | Highlights |
| :--- | :---: | :---: | :--- |
| [slides.json](file:///home/chuantian/projects/nihongo-dojo/data/extracted/slides.json) | **402** | **50 / 50** | All 56 PPTX decks + 9 grammar handout PDFs rendered as 1600px `.webp` images in `data/slides/` with bilingual EN + 简体中文 search summaries & grammar tags |
| [vocabulary.json](file:///home/chuantian/projects/nihongo-dojo/data/extracted/vocabulary.json) | **2,922** | **50 / 50** | Complete *Minna no Nihongo I & II* `L1–L50` + Classroom Language + Useful Words appendices; Kanji, Kana, Romaji, Furigana brackets, Verb Groups, EN + 简体中文 + Traditional synonyms |
| [transitivity_pairs.json](file:///home/chuantian/projects/nihongo-dojo/data/extracted/transitivity_pairs.json) | **20** | Cross-linked | Intransitive/Transitive (`自動詞 vs 他動詞`) pairs extracted from your class handouts and wired directly to `vocabulary.json` (`が` vs `を` hints) |
| [grammar_questions.json](file:///home/chuantian/projects/nihongo-dojo/data/extracted/grammar_questions.json) | **465** | **50 / 50** | Unambiguous 4-option MC drills from Textbook `問題`, ICLS Grammar Handouts (transitivity, Keigo, `と・ば・たら`), and Teacher-Verified Handwritten Homework (`homework_verified`) |
| [listening_drills.json](file:///home/chuantian/projects/nihongo-dojo/data/extracted/listening_drills.json) | **197** | **50 / 50** | Official *Minna no Nihongo* CD `聴解` dialogues (`男`/`女`) with `★` `(○)/(×)` keys & Q1 spoken responses extracted directly from the back `別冊` pages of your `初級I` and `初級２` PDFs |
| [personal_mistakes.json](file:///home/chuantian/projects/nihongo-dojo/data/extracted/personal_mistakes.json) | **82** | **43 / 50** | Real red-pen test/homework mistakes (`Bシーティーさん.pdf`, `E1シーティーさん.pdf`), `☆`-starred traps (`☆⑩ 教師になるために`), and handwritten margin notes (`に not wrong`, `状況説明时用 "が"`) |

## 2. 3-Layer Validation Results

### Layer 1 — Deterministic Automated Gate (`validate_data.py`: `Pydantic` + `Janome`)
- **Result**: **PASS (`ok: true`, `0` errors)** across all 3,586 validated records.
- **Auto-fixes applied during Layer 1**: Corrected 9 numeric+kanji furigana annotations (`2、3日`, `4分の1`, `5年生`, `110番`, `119番`, `上から2段目`, `前から2列目`, `2行目`, `3行目`) and updated `FURIGANA_PAIR_RE` to support digit-kanji ruby pairs cleanly.
- **Remaining benign warnings (`7`)**: Standard textbook multi-kanji pairs sharing one reading (`早い、速い`, `見ます、診ます`, `探します、捜します`, `降ろします、下ろします`) plus `iPS細胞` — verified accurate.

### Layer 2 & Layer 3 — Independent Visual Source Cross-Check & Linguistic Audit
- **Total items audited against original PNGs/photos**: **657** items across 4 independent passes (`Vocab B1/B2`, `Transitivity & Handouts`, `Textbook Mondai & CD Scripts`, `Handwritten Homework & Mistakes`).
- **4 Subtle Japanese Distractor Issues Caught & Fixed**:
  1. `L49 Keigo`: Replaced `来られました` distractor with `いらっしゃられました` (double honorific) because `来[こ]られました` would become ambiguously valid when furigana is toggled OFF.
  2. `L43 Homework Q5`: Replaced `いい` distractor (valid under L47 hearsay `いいそうです`) with strictly ungrammatical `いさ`.
  3. `L43 Homework Q8`: Replaced `咲く` distractor (valid under L47 hearsay `咲くそうですね`) with strictly ungrammatical `咲か`.
  4. `L45 Homework Q12`: Replaced polite `でしたのに` distractor with `ののに` so `だったのに` is unambiguously the sole correct choice.

## 3. Repeatable Skill Status
- Skill installed at `/home/chuantian/projects/nihongo-dojo/.agents/skills/nihongo-material-ingest/SKILL.md` and globally linked at `~/.gemini/config/skills/nihongo-material-ingest`.
- Whenever you add Intermediate 3 revision/test photos or future `L51+` chapters, `scan_delta.py` will process **only the newly added files**.

---

## 4. Milestone 2 — Intermediate Readings & Real-Life Casual Japanese Audit

| Dataset File | Count | Details | Layer 1 Errors | Layer 3 Linguistic Audit Fixes |
| :--- | :---: | :--- | :---: | :---: |
| [readings.json](file:///home/chuantian/projects/nihongo-dojo/data/extracted/readings.json) | **20** | `3` Upper-Beginner bridge (`L20–L25`) + `17` Intermediate (`L26–L50`), `160` sentences, `60` comprehension MCQs | **0** | **5** refinements applied |
| [casual_conversations.json](file:///home/chuantian/projects/nihongo-dojo/data/extracted/casual_conversations.json) | **36** | `317` multi-speaker turns (`9` Travel/Customer Keigo, `9` Casual `タメ口`, `8` Malaysia/Singapore vs. Japan, `8` Everyday Topics, `2` Politeness Switching), each with Textbook-vs-Real-Street notes | **0** | **20** refinements applied (keigo polish + split cross-word furigana) |

---

## 5. Milestone 3B — Multi-Engine Neural Audio Baking & `ffprobe` Validation

- **Total Baked `.mp3` Files**: **3,652** (`111.2 MB` total, hash-cached in `data/audio/audio_manifest.json`)
  - Casual Conversations: `317` per-turn clips + `36` full stitched dialogues (`VOICEVOX 0.26.2` cast + `edge-tts`)
  - Graded Readings: `160` per-sentence clips + `20` full stitched narrations
  - Textbook CD `聴解` Drills: `197` clips
  - Vocabulary Pronunciation: `2,922` reading-safe clips (`edge-tts` `Nanami` & `Keita`)
- **`ffprobe` Integrity Gate**: **3,652 / 3,652 passed (`0` failures)**.
