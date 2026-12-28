# 3-Layer Data & Audio Validation Checklist

Every batch of extracted or created Japanese learning data MUST pass all 3 layers below before marking a milestone or update complete.

## Layer 1: Deterministic Automated Gate (`validate_data.py`)
1. **Strict Pydantic Schema Validation**:
   - Every item has a unique `id`, valid `lesson` (`0..50+`), non-empty `meaning_en` / `meaning_zh` (or `en` / `zh`), and valid `source_file`.
2. **Furigana & Kana Reading Integrity (`Janome` Morphological Check)**:
   - Strip `[reading]` ruby brackets from `furigana` → must equal `kanji` (or full surface text) character-for-character!
   - Expand `[reading]` ruby brackets from `furigana` → must produce valid pure Hiragana/Katakana matching `kana`!
   - Tokenize Japanese text with `Janome` and flag any unknown gibberish tokens, broken brackets, or suspicious reading mismatches.
3. **Quiz Unambiguity Gate**:
   - Every multiple-choice item in `grammar_questions.json` must have `len(set(options)) == 4` and `options[correct_index] == correct_answer`.
   - **Strict Lesson Fidelity Rule**: All fixes and answer keys MUST strictly follow what is taught in the user's given lessons (`L1–L50`, PPT slides, ICLS grammar handouts, and marked homework). If there is ever a discrepancy between the given lessons and broader real-world Japanese grammar, DO NOT silently override it — flag it clearly and ask the user via `ask_question` to decide which one to use.

## Layer 2: Visual Source-to-Extraction Cross-Check (Extracted Materials)
1. Render source pages (`語彙ブック`, `2-3 L26.pdf`–`60-61.pdf`, grammar handouts, PPTX slides, textbook `問題` pages) as images.
2. Perform a visual cross-check comparing extracted JSON entries against the original scanned pages/slides:
   - Verify no vocabulary rows were skipped at page bottoms or `<会話>` / `<読み物>` sections.
   - Verify verb groups (`I`, `II`, `III`) and bracketed particle hints (`[時間に～]`) match the textbook print.
   - Verify slide summaries accurately reflect the teacher's PPT boxes, arrows, and `☓` warning notes (e.g., ICLS-specific restrictions like one-mora verbs in `お～します`).

## Layer 3: Independent Linguistic & Naturalness Audit (Created Content & Audio)
1. Launch an independent Japanese-linguistics critic pass over authored reading passages, `聴解` drills, and Real-Life Casual Conversations:
   - **Naturalness**: Idiomatic real Japanese (contractions `～てる`, `～ちゃう`, `～なきゃ`, natural aizuchi, natural particle omission in `タメ口`; genuine store/hotel `接客敬語` for staff).
   - **Syllabus Alignment**: Graded readings & `聴解` drills respect target lesson caps (≥90% within target lesson range, glossing any cultural/place noun).
   - **Trilingual Accuracy**: English and 简体中文 translations accurately convey nuance and tone.
2. **Audio Verification (`ffprobe` + Phonetic Pre-Flight)**:
   - Apply homograph/reading dictionary overrides prior to TTS synthesis.
   - Verify every `.mp3` decodes with zero errors, non-zero size, no leading/trailing clipping, and duration within expected bounds (`0.08s–0.32s` per mora + pause budget).
