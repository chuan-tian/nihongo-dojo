#!/usr/bin/env python3
"""Enriches vocabulary.json and slides.json with explicit [lesson_min, lesson_max] bands
and Janome-derived phonetic search indexes (search_hiragana, search_romaji, kanji_readings.json).
Strictly ordered: Imports -> Functions.
"""
from __future__ import annotations

import json
import re

from janome.tokenizer import Tokenizer

from common import (
    EXTRACTED_DIR,
    GRAMMAR_TERM_OVERRIDES,
    HAS_KANJI_RE,
    JP_PHRASE_RE,
    KANJI_READINGS_FILE,
    compute_slide_lesson_band,
    compute_vocab_lesson_band,
    hira_to_romaji,
    kata_to_hira,
)


def text_to_hiragana(tokenizer: Tokenizer, text: str, kanji_map: dict[str, str]) -> str:
    t = text
    for term, reading in sorted(GRAMMAR_TERM_OVERRIDES.items(), key=lambda kv: -len(kv[0])):
        if term in t:
            kanji_map[term] = reading
            t = t.replace(term, f" {reading} ")

    parts: list[str] = []
    for tok in tokenizer.tokenize(t):
        surf = tok.surface
        read = tok.reading if tok.reading and tok.reading != "*" else surf
        hira = kata_to_hira(read)
        parts.append(hira)
        if HAS_KANJI_RE.search(surf) and re.fullmatch(r"[\u3040-\u309f]+", hira):
            clean_surf = surf.strip()
            if clean_surf and clean_surf not in kanji_map:
                kanji_map[clean_surf] = hira

    for m in JP_PHRASE_RE.finditer(text):
        phrase = m.group(0)
        if HAS_KANJI_RE.search(phrase) and 2 <= len(phrase) <= 10 and phrase not in kanji_map:
            p_tmp = phrase
            for term, reading in sorted(GRAMMAR_TERM_OVERRIDES.items(), key=lambda kv: -len(kv[0])):
                p_tmp = p_tmp.replace(term, reading)
            h_tokens: list[str] = []
            ok = True
            for tok in tokenizer.tokenize(p_tmp):
                r = tok.reading if tok.reading and tok.reading != "*" else tok.surface
                h = kata_to_hira(r)
                if not re.fullmatch(r"[\u3040-\u309f]+", h):
                    ok = False
                    break
                h_tokens.append(h)
            if ok and h_tokens:
                kanji_map[phrase] = "".join(h_tokens)

    return "".join(parts)


def enrich_all() -> dict[str, int]:
    tokenizer = Tokenizer()
    kanji_map: dict[str, str] = dict(GRAMMAR_TERM_OVERRIDES)

    vocab_path = EXTRACTED_DIR / "vocabulary.json"
    vocab = json.loads(vocab_path.read_text(encoding="utf-8"))
    for v in vocab:
        l_min, l_max = compute_vocab_lesson_band(int(v.get("lesson") or 0), v.get("source_file", ""))
        v["lesson_min"] = l_min
        v["lesson_max"] = l_max

        clean_kana = kata_to_hira(re.sub(r"[～〜\s・()（）]", "", v["kana"]))
        if v.get("kanji"):
            clean_kanji = re.sub(r"[～〜\s・()（）]", "", v["kanji"])
            if clean_kanji and HAS_KANJI_RE.search(clean_kanji):
                kanji_map[clean_kanji] = clean_kana
        if v.get("dictionary_form") and HAS_KANJI_RE.search(v["dictionary_form"]):
            df_clean = re.sub(r"[～〜\s]", "", v["dictionary_form"])
            df_hira = "".join(
                kata_to_hira(t.reading if t.reading != "*" else t.surface)
                for t in tokenizer.tokenize(df_clean)
            )
            if re.fullmatch(r"[\u3040-\u309f]+", df_hira):
                kanji_map.setdefault(df_clean, df_hira)

    vocab_path.write_text(json.dumps(vocab, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    slides_path = EXTRACTED_DIR / "slides.json"
    slides = json.loads(slides_path.read_text(encoding="utf-8"))
    for sl in slides:
        l_min, l_max = compute_slide_lesson_band(sl.get("lesson"), sl.get("source_file", ""))
        sl["lesson_min"] = l_min
        sl["lesson_max"] = l_max

        jp_blob = " ".join(
            [
                sl.get("title", ""),
                " ".join(sl.get("grammar_tags", [])),
                " ".join(sl.get("key_patterns", [])),
                sl.get("raw_text", ""),
            ]
        )
        hira_blob = text_to_hiragana(tokenizer, jp_blob, kanji_map)
        hira_norm = re.sub(r"\s+", " ", hira_blob).strip()
        romaji_norm = re.sub(r"\s+", " ", hira_to_romaji(hira_norm)).strip().lower()
        sl["search_hiragana"] = hira_norm
        sl["search_romaji"] = romaji_norm

    slides_path.write_text(json.dumps(slides, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    KANJI_READINGS_FILE.write_text(json.dumps(kanji_map, ensure_ascii=False, sort_keys=True) + "\n", encoding="utf-8")

    return {"vocab": len(vocab), "slides": len(slides), "kanji_readings": len(kanji_map)}


def main() -> None:
    counts = enrich_all()
    print(
        f"Enriched {counts['vocab']} vocab items, {counts['slides']} slides, "
        f"and {counts['kanji_readings']} kanji readings -> {KANJI_READINGS_FILE}"
    )


if __name__ == "__main__":
    main()
