#!/usr/bin/env python3
"""Layer 1 Deterministic Validator for Nihongo Dojo extracted datasets.
Checks Pydantic schemas, furigana<->kanji/kana mathematical consistency, Janome tokenization,
slide WebP image existence, and unambiguous quiz distractors.
"""
from __future__ import annotations

import argparse
import json
import sys
from typing import Literal

from janome.tokenizer import Tokenizer
from pydantic import BaseModel, Field, ValidationError

from common import (
    DATA_DIR,
    EXTRACTED_DIR,
    KANA_ONLY_RE,
    KANJI_READINGS_FILE,
    expand_furigana,
    normalize_vocab_surface,
    strip_furigana,
)


class SlideCard(BaseModel):
    id: str
    lesson: int | None = Field(default=None, ge=0, le=100)
    lesson_min: int | None = Field(default=None, ge=1, le=100)
    lesson_max: int | None = Field(default=None, ge=1, le=100)
    level: Literal["beginner", "intermediate"]
    category: Literal["lesson_ppt", "grammar_handout", "worksheet"]
    title: str = Field(min_length=2)
    image_path: str
    raw_text: str
    grammar_tags: list[str] = Field(min_length=1)
    summary_en: str = Field(min_length=5)
    summary_zh: str = Field(min_length=3)
    key_patterns: list[str]
    search_hiragana: str | None = None
    search_romaji: str | None = None
    source_file: str
    page_or_slide: int = Field(ge=1)


class TransitivityInfo(BaseModel):
    kind: Literal["intransitive", "transitive"]
    pair_id: str | None = None
    pair_word: str | None = None
    typical_particle: Literal["が", "を", "に"]


class VocabItem(BaseModel):
    id: str
    lesson: int = Field(ge=0, le=100)
    lesson_min: int | None = Field(default=None, ge=1, le=100)
    lesson_max: int | None = Field(default=None, ge=1, le=100)
    section: Literal["main", "kaiwa", "yomimono", "reference"]
    kana: str = Field(min_length=1)
    kanji: str | None = None
    furigana: str = Field(min_length=1)
    dictionary_form: str | None = None
    romaji: str = Field(min_length=1)
    pos: Literal[
        "verb-1",
        "verb-2",
        "verb-3",
        "i-adj",
        "na-adj",
        "noun",
        "adverb",
        "expression",
        "particle",
        "counter",
        "pronoun",
        "conjunction",
    ]
    transitivity: TransitivityInfo | None = None
    meaning_en: str = Field(min_length=1)
    meaning_zh: str = Field(min_length=1)
    accepted_en: list[str] = Field(min_length=1)
    accepted_zh: list[str] = Field(min_length=1)
    particle_hint: str | None = None
    tags: list[str]
    example_jp: str | None = None
    example_en: str | None = None
    example_zh: str | None = None
    audio_path: str | None = None
    source_file: str
    source_page: int = Field(ge=1)


class GrammarQuestion(BaseModel):
    id: str
    lesson: int = Field(ge=1, le=100)
    question_type: Literal[
        "particle",
        "verb_form",
        "vocab_usage",
        "adjective",
        "transitivity",
        "keigo",
        "conjugation",
        "grammar_pattern",
    ]
    prompt_jp: str = Field(min_length=4)
    prompt_en: str = Field(min_length=3)
    prompt_zh: str = Field(min_length=2)
    options: list[str] = Field(min_length=4, max_length=4)
    correct_index: int = Field(ge=0, le=3)
    correct_answer: str = Field(min_length=1)
    explanation_en: str = Field(min_length=8)
    explanation_zh: str = Field(min_length=5)
    tags: list[str] = Field(min_length=1)
    related_slide_ids: list[str] = Field(default_factory=list)
    source_type: Literal["textbook_mondai", "grammar_handout", "ppt_drill", "homework_verified"]
    source_file: str


class ListeningTurn(BaseModel):
    speaker: str
    gender: Literal["female", "male"]
    jp: str = Field(min_length=1)
    furigana: str = Field(min_length=1)
    en: str = Field(min_length=1)
    zh: str = Field(min_length=1)


class ListeningDrill(BaseModel):
    id: str
    lesson: int = Field(ge=1, le=100)
    track_label: str
    drill_type: Literal["qa_response", "dialogue_true_false", "dialogue_mc"]
    turns: list[ListeningTurn] = Field(min_length=1)
    statement_jp: str | None = None
    statement_furigana: str | None = None
    statement_en: str | None = None
    statement_zh: str | None = None
    question_jp: str | None = None
    options: list[str] = Field(min_length=2)
    correct_index: int = Field(ge=0)
    explanation_en: str = Field(min_length=5)
    explanation_zh: str = Field(min_length=4)
    audio_path: str | None = None
    source_file: str


def validate_all(strict_files: list[str] | None = None) -> tuple[bool, dict]:
    tokenizer = Tokenizer()
    errors: list[str] = []
    warnings: list[str] = []
    stats: dict[str, int] = {}

    slide_ids: set[str] = set()
    slides_file = EXTRACTED_DIR / "slides.json"
    if slides_file.exists():
        raw = json.loads(slides_file.read_text(encoding="utf-8"))
        stats["slides"] = len(raw)
        for i, item in enumerate(raw):
            try:
                sc = SlideCard.model_validate(item)
                if sc.id in slide_ids:
                    errors.append(f"slides.json[{i}]: duplicate id {sc.id}")
                slide_ids.add(sc.id)
                if sc.lesson_min and sc.lesson_max and sc.lesson_min > sc.lesson_max:
                    errors.append(f"slides.json[{sc.id}]: lesson_min {sc.lesson_min} > lesson_max {sc.lesson_max}")
                img = DATA_DIR / sc.image_path
                if not img.exists():
                    errors.append(f"slides.json[{sc.id}]: missing WebP file {img}")
            except ValidationError as e:
                errors.append(f"slides.json[{i}] schema error: {e}")
    elif strict_files and "slides.json" in strict_files:
        errors.append("Missing slides.json")

    vocab_file = EXTRACTED_DIR / "vocabulary.json"
    vocab_ids: set[str] = set()
    if vocab_file.exists():
        raw = json.loads(vocab_file.read_text(encoding="utf-8"))
        stats["vocabulary"] = len(raw)
        lessons_covered = set()
        for i, item in enumerate(raw):
            try:
                v = VocabItem.model_validate(item)
                if v.id in vocab_ids:
                    errors.append(f"vocabulary.json[{i}]: duplicate id {v.id}")
                vocab_ids.add(v.id)
                lessons_covered.add(v.lesson)

                # Check bracket balance
                if v.furigana.count("[") != v.furigana.count("]"):
                    errors.append(f"vocabulary.json[{v.id}]: unbalanced brackets in furigana '{v.furigana}'")

                surface = strip_furigana(v.furigana)
                expected_surface = v.kanji if v.kanji else v.kana
                if normalize_vocab_surface(surface) != normalize_vocab_surface(expected_surface):
                    errors.append(
                        f"vocabulary.json[{v.id}]: furigana surface '{surface}' != expected '{expected_surface}'"
                    )

                if v.lesson_min and v.lesson_max and v.lesson_min > v.lesson_max:
                    errors.append(f"vocabulary.json[{v.id}]: lesson_min {v.lesson_min} > lesson_max {v.lesson_max}")
                expanded = expand_furigana(v.furigana)
                if not KANA_ONLY_RE.match(expanded):
                    errors.append(
                        f"vocabulary.json[{v.id}]: unannotated kanji remained after furigana expansion: '{expanded}'"
                    )
                if normalize_vocab_surface(expanded) != normalize_vocab_surface(v.kana):
                    warnings.append(
                        f"vocabulary.json[{v.id}]: expanded furigana '{expanded}' differs slightly from kana '{v.kana}'"
                    )

                # Janome sanity check
                tokens = list(tokenizer.tokenize(surface))
                if not tokens:
                    errors.append(f"vocabulary.json[{v.id}]: Janome produced 0 tokens for '{surface}'")
            except ValidationError as e:
                errors.append(f"vocabulary.json[{i}] schema error: {e}")
        stats["vocab_lessons_covered"] = len([l for l in lessons_covered if 1 <= l <= 50])
    elif strict_files and "vocabulary.json" in strict_files:
        errors.append("Missing vocabulary.json")

    gq_file = EXTRACTED_DIR / "grammar_questions.json"
    if gq_file.exists():
        raw = json.loads(gq_file.read_text(encoding="utf-8"))
        stats["grammar_questions"] = len(raw)
        gq_ids: set[str] = set()
        for i, item in enumerate(raw):
            try:
                q = GrammarQuestion.model_validate(item)
                if q.id in gq_ids:
                    errors.append(f"grammar_questions.json[{i}]: duplicate id {q.id}")
                gq_ids.add(q.id)
                if len(set(o.strip() for o in q.options)) != 4:
                    errors.append(f"grammar_questions.json[{q.id}]: duplicate options {q.options}")
                if q.options[q.correct_index] != q.correct_answer:
                    errors.append(
                        f"grammar_questions.json[{q.id}]: options[{q.correct_index}] != correct_answer '{q.correct_answer}'"
                    )
                if q.prompt_jp.count("[") != q.prompt_jp.count("]"):
                    errors.append(f"grammar_questions.json[{q.id}]: unbalanced furigana brackets in prompt_jp")
                for sid in q.related_slide_ids:
                    if slide_ids and sid not in slide_ids:
                        warnings.append(f"grammar_questions.json[{q.id}]: unknown related_slide_id '{sid}'")
            except ValidationError as e:
                errors.append(f"grammar_questions.json[{i}] schema error: {e}")
    elif strict_files and "grammar_questions.json" in strict_files:
        errors.append("Missing grammar_questions.json")

    ld_file = EXTRACTED_DIR / "listening_drills.json"
    if ld_file.exists():
        raw = json.loads(ld_file.read_text(encoding="utf-8"))
        stats["listening_drills"] = len(raw)
        ld_ids: set[str] = set()
        for i, item in enumerate(raw):
            try:
                d = ListeningDrill.model_validate(item)
                if d.id in ld_ids:
                    errors.append(f"listening_drills.json[{i}]: duplicate id {d.id}")
                ld_ids.add(d.id)
                if d.correct_index >= len(d.options):
                    errors.append(f"listening_drills.json[{d.id}]: correct_index out of range")
                for t in d.turns:
                    if t.furigana.count("[") != t.furigana.count("]"):
                        errors.append(f"listening_drills.json[{d.id}]: unbalanced brackets in turn '{t.furigana}'")
            except ValidationError as e:
                errors.append(f"listening_drills.json[{i}] schema error: {e}")
    elif strict_files and "listening_drills.json" in strict_files:
        errors.append("Missing listening_drills.json")

    if KANJI_READINGS_FILE.exists():
        kr = json.loads(KANJI_READINGS_FILE.read_text(encoding="utf-8"))
        stats["kanji_readings"] = len(kr)
    else:
        errors.append(f"Missing phonetic index {KANJI_READINGS_FILE}")

    ok = len(errors) == 0
    return ok, {"ok": ok, "stats": stats, "error_count": len(errors), "warning_count": len(warnings), "errors": errors[:50], "warnings": warnings[:50]}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--require", nargs="*", default=None)
    args = parser.parse_args()
    ok, report = validate_all(strict_files=args.require)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
