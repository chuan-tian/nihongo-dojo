#!/usr/bin/env python3
"""Assembles and normalizes extracted shards into canonical data/extracted/*.json files:
- slides.json
- vocabulary.json (with automatic furigana/kana repair & transitivity pair cross-linking!)
- grammar_questions.json (with slide cross-linking!)
- listening_drills.json
"""
from __future__ import annotations

import glob
import json
import re
from pathlib import Path

from common import (
    EXTRACTED_DIR,
    HAS_KANJI_RE,
    RAW_SLIDES_FILE,
    VALID_POS,
    expand_furigana,
    strip_furigana,
)
from enrich_search_and_bands import enrich_all

SHARDS_DIR = Path("/home/chuantian/.gemini/antigravity/brain/aa61411b-1a54-45db-9ac5-c1d43352db09/scratch/shards")

POS_ALIAS_MAP = {
    "verb1": "verb-1",
    "verb_1": "verb-1",
    "v1": "verb-1",
    "godan": "verb-1",
    "verb2": "verb-2",
    "verb_2": "verb-2",
    "v2": "verb-2",
    "ichidan": "verb-2",
    "verb3": "verb-3",
    "verb_3": "verb-3",
    "v3": "verb-3",
    "verb": "verb-1",
    "iadj": "i-adj",
    "i_adj": "i-adj",
    "naadj": "na-adj",
    "na_adj": "na-adj",
    "adj": "i-adj",
    "phrase": "expression",
}


def align_furigana(kanji: str | None, kana: str, furigana: str) -> tuple[str | None, str, str]:
    """Guarantees mathematical consistency between kanji, kana, and furigana."""
    kana = re.sub(r"\s+", " ", kana).strip()
    if kanji is not None:
        kanji = kanji.strip()
        if not kanji or kanji == kana or not HAS_KANJI_RE.search(kanji):
            kanji = None

    if kanji is None:
        return None, kana, kana

    furigana = (furigana or "").strip()
    # Check if existing furigana already satisfies both invariants
    if (
        furigana.count("[") == furigana.count("]")
        and strip_furigana(furigana) == kanji
        and not HAS_KANJI_RE.search(expand_furigana(furigana))
    ):
        return kanji, kana, furigana

    # Automatic okurigana prefix/suffix matcher to build exact Kanji[reading] annotation!
    k_clean = kanji.replace("～", "").replace("〜", "")
    r_clean = kana.replace("～", "").replace("〜", "")
    prefix_tilde = "～" if kanji.startswith(("～", "〜")) else ""
    suffix_tilde = "～" if kanji.endswith(("～", "〜")) and not prefix_tilde else ""

    # Match leading kana
    pre_len = 0
    while pre_len < len(k_clean) and pre_len < len(r_clean) and k_clean[pre_len] == r_clean[pre_len] and not HAS_KANJI_RE.match(k_clean[pre_len]):
        pre_len += 1

    # Match trailing okurigana
    suf_len = 0
    while (
        suf_len < (len(k_clean) - pre_len)
        and suf_len < (len(r_clean) - pre_len)
        and k_clean[len(k_clean) - 1 - suf_len] == r_clean[len(r_clean) - 1 - suf_len]
        and not HAS_KANJI_RE.match(k_clean[len(k_clean) - 1 - suf_len])
    ):
        suf_len += 1

    k_core = k_clean[pre_len : len(k_clean) - suf_len if suf_len else len(k_clean)]
    r_core = r_clean[pre_len : len(r_clean) - suf_len if suf_len else len(r_clean)]
    pre_str = k_clean[:pre_len]
    suf_str = k_clean[len(k_clean) - suf_len :] if suf_len else ""

    if k_core and r_core and not HAS_KANJI_RE.search(r_core):
        # Also check if single internal kana split exists (e.g. 間に合います -> 間 + に + 合)
        rebuilt = f"{prefix_tilde}{pre_str}{k_core}[{r_core}]{suf_str}{suffix_tilde}"
        for mid_idx, ch in enumerate(k_core):
            if not HAS_KANJI_RE.match(ch) and 0 < mid_idx < len(k_core) - 1:
                left_k, right_k = k_core[:mid_idx], k_core[mid_idx + 1 :]
                if HAS_KANJI_RE.search(left_k) and HAS_KANJI_RE.search(right_k) and r_core.count(ch) == 1:
                    r_split = r_core.index(ch)
                    left_r, right_r = r_core[:r_split], r_core[r_split + 1 :]
                    if left_r and right_r:
                        rebuilt = f"{prefix_tilde}{pre_str}{left_k}[{left_r}]{ch}{right_k}[{right_r}]{suf_str}{suffix_tilde}"
                        break
        if strip_furigana(rebuilt) == kanji and not HAS_KANJI_RE.search(expand_furigana(rebuilt)):
            return kanji, kana, rebuilt

    return kanji, kana, f"{kanji}[{r_clean}]"


def normalize_pos(raw_pos: str) -> str:
    p = (raw_pos or "noun").strip().lower()
    p = POS_ALIAS_MAP.get(p, p)
    return p if p in VALID_POS else "expression"


def assemble() -> None:
    EXTRACTED_DIR.mkdir(parents=True, exist_ok=True)
    raw_slides = {s["id"]: s for s in json.loads(RAW_SLIDES_FILE.read_text(encoding="utf-8"))}

    # 1. Assemble Slides
    slides_out: list[dict] = []
    seen_slides: set[str] = set()
    for sf in sorted(glob.glob(str(SHARDS_DIR / "slides_*.json"))):
        for item in json.loads(Path(sf).read_text(encoding="utf-8")):
            sid = item.get("id")
            if not sid or sid in seen_slides:
                continue
            base = raw_slides.get(sid, {})
            seen_slides.add(sid)
            slides_out.append(
                {
                    "id": sid,
                    "lesson": item.get("lesson", base.get("lesson")),
                    "level": item.get("level", base.get("level", "beginner")),
                    "category": item.get("category", base.get("category", "lesson_ppt")),
                    "title": (item.get("title") or base.get("deck_name") or sid).strip(),
                    "image_path": base.get("image_path") or item["image_path"],
                    "raw_text": base.get("raw_text", item.get("raw_text", "")),
                    "grammar_tags": item.get("grammar_tags") or [f"L{base.get('lesson') or 0}"],
                    "summary_en": (item.get("summary_en") or "Class grammar slide.").strip(),
                    "summary_zh": (item.get("summary_zh") or "课堂语法幻灯片。").strip(),
                    "key_patterns": item.get("key_patterns") or [],
                    "source_file": base.get("source_file") or item["source_file"],
                    "page_or_slide": int(base.get("page_or_slide") or item.get("page_or_slide") or 1),
                }
            )

    # Backfill any raw slide if missed
    for sid, base in raw_slides.items():
        if sid not in seen_slides:
            slides_out.append(
                {
                    "id": sid,
                    "lesson": base.get("lesson"),
                    "level": base.get("level", "beginner"),
                    "category": base.get("category", "lesson_ppt"),
                    "title": f"{base.get('deck_name')} (Slide {base.get('page_or_slide')})",
                    "image_path": base["image_path"],
                    "raw_text": base.get("raw_text", ""),
                    "grammar_tags": [f"L{base.get('lesson')}"] if base.get("lesson") else ["reference"],
                    "summary_en": "Class grammar reference slide.",
                    "summary_zh": "课堂语法参考幻灯片。",
                    "key_patterns": [],
                    "source_file": base["source_file"],
                    "page_or_slide": int(base.get("page_or_slide", 1)),
                }
            )

    (EXTRACTED_DIR / "slides.json").write_text(json.dumps(slides_out, ensure_ascii=False, indent=2), encoding="utf-8")

    # Build lesson -> slide_ids lookup
    lesson_slides: dict[int, list[str]] = {}
    for sc in slides_out:
        if sc["lesson"]:
            lesson_slides.setdefault(sc["lesson"], []).append(sc["id"])

    # 2. Assemble Vocabulary + Cross-Link Transitivity Pairs!
    trans_file = SHARDS_DIR / "transitivity_pairs.json"
    trans_pairs = json.loads(trans_file.read_text(encoding="utf-8")) if trans_file.exists() else []
    if trans_file.exists():
        (EXTRACTED_DIR / "transitivity_pairs.json").write_text(
            json.dumps(trans_pairs, ensure_ascii=False, indent=2), encoding="utf-8"
        )

    vocab_files = sorted(glob.glob(str(SHARDS_DIR / "vocab_b1_*.json"))) + sorted(
        glob.glob(str(SHARDS_DIR / "vocab_b2_*.json"))
    )
    vocab_out: list[dict] = []
    seen_vocab_keys: set[tuple[int, str, str]] = set()
    lesson_counters: dict[int, int] = {}

    for vf in vocab_files:
        for item in json.loads(Path(vf).read_text(encoding="utf-8")):
            lesson = int(item.get("lesson") or 0)
            kana = (item.get("kana") or "").strip()
            if not kana:
                continue
            kanji = item.get("kanji")
            kanji, kana, furigana = align_furigana(kanji, kana, item.get("furigana", ""))
            dedup_key = (lesson, kana, kanji or "")
            if dedup_key in seen_vocab_keys:
                continue
            seen_vocab_keys.add(dedup_key)

            lesson_counters[lesson] = lesson_counters.get(lesson, 0) + 1
            vid = f"v-L{lesson:02d}-{lesson_counters[lesson]:03d}"

            sec = (item.get("section") or "main").strip().lower()
            if sec not in {"main", "kaiwa", "yomimono", "reference"}:
                sec = "reference" if lesson == 0 else "main"

            en = (item.get("meaning_en") or "").strip() or kana
            zh = (item.get("meaning_zh") or "").strip() or en
            acc_en = [s.strip().lower() for s in (item.get("accepted_en") or [en]) if str(s).strip()] or [en.lower()]
            acc_zh = [s.strip() for s in (item.get("accepted_zh") or [zh]) if str(s).strip()] or [zh]

            vocab_out.append(
                {
                    "id": vid,
                    "lesson": lesson,
                    "section": sec,
                    "kana": kana,
                    "kanji": kanji,
                    "furigana": furigana,
                    "dictionary_form": item.get("dictionary_form"),
                    "romaji": (item.get("romaji") or kana).strip().lower(),
                    "pos": normalize_pos(item.get("pos", "noun")),
                    "transitivity": None,
                    "meaning_en": en,
                    "meaning_zh": zh,
                    "accepted_en": acc_en,
                    "accepted_zh": acc_zh,
                    "particle_hint": item.get("particle_hint"),
                    "tags": [str(t) for t in (item.get("tags") or [])],
                    "example_jp": item.get("example_jp"),
                    "example_en": item.get("example_en"),
                    "example_zh": item.get("example_zh"),
                    "audio_path": None,
                    "source_file": item.get("source_file") or "Textbook",
                    "source_page": max(1, int(item.get("source_page") or 1)),
                }
            )

    # Wire transitivity pairs onto vocabulary items
    by_surface: dict[str, dict] = {}
    for v in vocab_out:
        if v["kanji"]:
            by_surface.setdefault(v["kanji"], v)
        by_surface.setdefault(v["kana"], v)

    for pair in trans_pairs:
        vi = by_surface.get(pair.get("intransitive_kanji", "")) or by_surface.get(pair.get("intransitive_kana", ""))
        vt = by_surface.get(pair.get("transitive_kanji", "")) or by_surface.get(pair.get("transitive_kana", ""))
        if vi:
            vi["transitivity"] = {
                "kind": "intransitive",
                "pair_id": vt["id"] if vt else None,
                "pair_word": pair.get("transitive_kanji") or pair.get("transitive_kana"),
                "typical_particle": "が",
            }
            if "自動詞 vs 他動詞" not in vi["tags"]:
                vi["tags"].append("自動詞 vs 他動詞")
            if not vi["example_jp"] and pair.get("example_intransitive_jp"):
                vi["example_jp"] = pair["example_intransitive_jp"]
        if vt:
            vt["transitivity"] = {
                "kind": "transitive",
                "pair_id": vi["id"] if vi else None,
                "pair_word": pair.get("intransitive_kanji") or pair.get("intransitive_kana"),
                "typical_particle": "を",
            }
            if "自動詞 vs 他動詞" not in vt["tags"]:
                vt["tags"].append("自動詞 vs 他動詞")
            if not vt["example_jp"] and pair.get("example_transitive_jp"):
                vt["example_jp"] = pair["example_transitive_jp"]

    (EXTRACTED_DIR / "vocabulary.json").write_text(
        json.dumps(vocab_out, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    # 3. Assemble Grammar Questions (Textbook Mondai + Handouts + Teacher-Verified Homework!)
    gq_files = sorted(glob.glob(str(SHARDS_DIR / "grammar_*.json"))) + sorted(
        glob.glob(str(SHARDS_DIR / "homework_questions_*.json"))
    )
    gq_out: list[dict] = []
    valid_qtypes = {
        "particle",
        "verb_form",
        "vocab_usage",
        "adjective",
        "transitivity",
        "keigo",
        "conjugation",
        "grammar_pattern",
    }
    for gf in gq_files:
        for item in json.loads(Path(gf).read_text(encoding="utf-8")):
            opts = [str(o).strip() for o in (item.get("options") or []) if str(o).strip()]
            # Deduplicate options if needed
            if len(set(opts)) != 4:
                continue
            cidx = int(item.get("correct_index", 0))
            if not (0 <= cidx < 4):
                cidx = 0
            lesson = max(1, min(50, int(item.get("lesson") or 1)))
            qtype = (item.get("question_type") or "grammar_pattern").strip()
            if qtype not in valid_qtypes:
                qtype = "grammar_pattern"
            rel_slides = [sid for sid in (item.get("related_slide_ids") or []) if sid in seen_slides]
            if not rel_slides and lesson in lesson_slides:
                rel_slides = lesson_slides[lesson][:2]
            prompt_jp = (item.get("prompt_jp") or "").strip()
            if prompt_jp.count("[") != prompt_jp.count("]"):
                prompt_jp = prompt_jp.replace("[", "").replace("]", "")
            qid = f"gq-L{lesson:02d}-{len(gq_out)+1:04d}"
            stype = item.get("source_type", "textbook_mondai")
            if stype not in {"textbook_mondai", "grammar_handout", "ppt_drill", "homework_verified"}:
                stype = "textbook_mondai"
            gq_out.append(
                {
                    "id": qid,
                    "lesson": lesson,
                    "question_type": qtype,
                    "prompt_jp": prompt_jp,
                    "prompt_en": (item.get("prompt_en") or "Choose the correct answer.").strip(),
                    "prompt_zh": (item.get("prompt_zh") or "请选择正确的选项。").strip(),
                    "options": opts,
                    "correct_index": cidx,
                    "correct_answer": opts[cidx],
                    "explanation_en": (item.get("explanation_en") or "Matches the lesson grammar rule.").strip(),
                    "explanation_zh": (item.get("explanation_zh") or "符合本课语法规则。").strip(),
                    "tags": [str(t) for t in (item.get("tags") or [f"L{lesson}"])] or [f"L{lesson}"],
                    "related_slide_ids": rel_slides,
                    "source_type": stype,
                    "source_file": item.get("source_file") or "Textbook",
                }
            )

    (EXTRACTED_DIR / "grammar_questions.json").write_text(
        json.dumps(gq_out, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    # 4. Assemble Official CD Listening Drills
    ld_files = sorted(glob.glob(str(SHARDS_DIR / "listening_*.json")))
    ld_out: list[dict] = []
    for lf in ld_files:
        for item in json.loads(Path(lf).read_text(encoding="utf-8")):
            turns_raw = item.get("turns") or []
            turns = []
            for t in turns_raw:
                furi = (t.get("furigana") or t.get("jp") or "").strip()
                if furi.count("[") != furi.count("]"):
                    furi = (t.get("jp") or "").strip()
                gender = "male" if t.get("gender") == "male" or "男" in str(t.get("speaker", "")) else "female"
                turns.append(
                    {
                        "speaker": str(t.get("speaker") or ("男" if gender == "male" else "女")),
                        "gender": gender,
                        "jp": (t.get("jp") or strip_furigana(furi)).strip(),
                        "furigana": furi,
                        "en": (t.get("en") or "").strip() or "...",
                        "zh": (t.get("zh") or "").strip() or "...",
                    }
                )
            if not turns:
                continue
            opts = [str(o).strip() for o in (item.get("options") or ["正しい（○）", "正しくない（×）"])]
            cidx = int(item.get("correct_index", 0))
            if not (0 <= cidx < len(opts)):
                cidx = 0
            lesson = max(1, min(50, int(item.get("lesson") or 1)))
            dtype = item.get("drill_type", "dialogue_true_false")
            if dtype not in {"qa_response", "dialogue_true_false", "dialogue_mc"}:
                dtype = "dialogue_true_false" if len(opts) == 2 else "qa_response"
            stmt_furi = item.get("statement_furigana")
            if stmt_furi and stmt_furi.count("[") != stmt_furi.count("]"):
                stmt_furi = item.get("statement_jp")
            ld_out.append(
                {
                    "id": f"ld-L{lesson:02d}-{len(ld_out)+1:04d}",
                    "lesson": lesson,
                    "track_label": str(item.get("track_label") or f"L{lesson} Listening"),
                    "drill_type": dtype,
                    "turns": turns,
                    "statement_jp": item.get("statement_jp"),
                    "statement_furigana": stmt_furi,
                    "statement_en": item.get("statement_en"),
                    "statement_zh": item.get("statement_zh"),
                    "question_jp": item.get("question_jp") or "正しいですか。",
                    "options": opts,
                    "correct_index": cidx,
                    "explanation_en": (item.get("explanation_en") or "Based on the spoken dialogue.").strip(),
                    "explanation_zh": (item.get("explanation_zh") or "根据听力对话内容判断。").strip(),
                    "audio_path": None,
                    "source_file": item.get("source_file") or "Textbook CD Script",
                }
            )

    (EXTRACTED_DIR / "listening_drills.json").write_text(
        json.dumps(ld_out, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    # 5. Assemble Personal Class Mistakes & Handwritten Study Notes
    mistake_files = sorted(glob.glob(str(SHARDS_DIR / "mistakes_*.json")))
    mistakes_out: list[dict] = []
    for mf in mistake_files:
        for item in json.loads(Path(mf).read_text(encoding="utf-8")):
            mistakes_out.append(
                {
                    "id": f"mk-{len(mistakes_out)+1:03d}",
                    "lesson": int(item.get("lesson") or 1),
                    "category": str(item.get("category") or "grammar_trap"),
                    "prompt_or_context": str(item.get("prompt_or_context") or "").strip(),
                    "your_answer_or_note": str(item.get("your_answer_or_note") or "").strip(),
                    "correct_answer": str(item.get("correct_answer") or "").strip(),
                    "explanation_en": str(item.get("explanation_en") or "").strip(),
                    "explanation_zh": str(item.get("explanation_zh") or "").strip(),
                    "tags": [str(t) for t in (item.get("tags") or [])],
                    "source_file": str(item.get("source_file") or "Homework Answer Photo"),
                }
            )

    (EXTRACTED_DIR / "personal_mistakes.json").write_text(
        json.dumps(mistakes_out, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    enrich_counts = enrich_all()

    print(
        json.dumps(
            {
                "slides": len(slides_out),
                "vocabulary": len(vocab_out),
                "kanji_readings": enrich_counts["kanji_readings"],
                "transitivity_pairs": len(trans_pairs),
                "grammar_questions": len(gq_out),
                "listening_drills": len(ld_out),
                "personal_mistakes_and_notes": len(mistakes_out),
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    assemble()
