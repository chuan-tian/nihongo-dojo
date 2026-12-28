#!/usr/bin/env python3
"""Shared constants, path definitions, furigana utilities, and Japanese kana/romaji helpers
reused across all nihongo-material-ingest skill scripts.
Strictly ordered: Imports -> Constants -> Functions.
"""
from __future__ import annotations

import re
from pathlib import Path

SOURCE_ROOT = Path("/mnt/c/Users/chuantian/Documents/Nihongo")
PROJECT_ROOT = Path("/home/chuantian/projects/nihongo-dojo")
DATA_DIR = PROJECT_ROOT / "data"
EXTRACTED_DIR = DATA_DIR / "extracted"
SLIDES_DIR = DATA_DIR / "slides"
AUDIO_DIR = DATA_DIR / "audio"
MANIFEST_PATH = DATA_DIR / "manifest.json"
AUDIO_MANIFEST_PATH = AUDIO_DIR / "audio_manifest.json"
RAW_SLIDES_FILE = EXTRACTED_DIR / "_raw_slides.json"
KANJI_READINGS_FILE = EXTRACTED_DIR / "kanji_readings.json"

FURIGANA_PAIR_RE = re.compile(r"([0-9０-９\u4e00-\u9fff々ヶ〆]+)\[([^\[\]]+)\]")
HAS_KANJI_RE = re.compile(r"[\u4e00-\u9fff々ヶ〆]")
JP_PHRASE_RE = re.compile(r"[\u3040-\u309f\u30a0-\u30ffー\u4e00-\u9fff々ヶ〆]+")
KANA_ONLY_RE = re.compile(
    r"^[\u3040-\u309f\u30a0-\u30ffー・〜～\s0-9０-９a-zA-Z（）()［］\[\]「」、。！？…\-]+$"
)

VALID_POS = {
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
}

GRAMMAR_TERM_OVERRIDES = {
    "て形": "てけい",
    "た形": "たけい",
    "ない形": "ないけい",
    "ます形": "ますけい",
    "辞書形": "じしょけい",
    "普通形": "ふつうけい",
    "可能形": "かのうけい",
    "可能動詞": "かのうどうし",
    "条件形": "じょうけんけい",
    "意向形": "いこうけい",
    "命令形": "めいれいけい",
    "禁止形": "きんしけい",
    "受身形": "うけみけい",
    "受身": "うけみ",
    "使役形": "しえきけい",
    "使役受身": "しえきうけみ",
    "使役": "しえき",
    "自動詞": "じどうし",
    "他動詞": "たどうし",
    "尊敬語": "そんけいご",
    "謙譲語": "けんじょうご",
    "丁寧語": "ていねいご",
    "二重敬語": "にじゅうけいご",
    "敬語": "けいご",
    "疑問詞": "ぎもんし",
    "名詞": "めいし",
    "動詞": "どうし",
    "形容詞": "けいようし",
    "い形容詞": "いけいようし",
    "な形容詞": "なけいようし",
    "副詞": "ふくし",
    "助詞": "じょし",
}

VOWEL_OF_HIRA: dict[str, str] = {
    **{ch: "あ" for ch in "あかさたなはまやらわがざだばぱゃぁ"},
    **{ch: "い" for ch in "いきしちにひみりぎじぢびぴぃ"},
    **{ch: "う" for ch in "うくすつぬふむゆるぐずづぶぷぅゅ"},
    **{ch: "い" for ch in "えけせてねへめれげぜでべぺぇ"},
    **{ch: "う" for ch in "おこそとのほもよろをごぞどぼぽぉょ"},
}

HIRA_DIGRAPH_ROMAJI = {
    "きゃ": "kya", "きゅ": "kyu", "きょ": "kyo",
    "しゃ": "sha", "しゅ": "shu", "しょ": "sho",
    "ちゃ": "cha", "ちゅ": "chu", "ちょ": "cho",
    "にゃ": "nya", "にゅ": "nyu", "にょ": "nyo",
    "ひゃ": "hya", "ひゅ": "hyu", "ひょ": "hyo",
    "みゃ": "mya", "みゅ": "myu", "みょ": "myo",
    "りゃ": "rya", "りゅ": "ryu", "りょ": "ryo",
    "ぎゃ": "gya", "ぎゅ": "gyu", "ぎょ": "gyo",
    "じゃ": "ja",  "じゅ": "ju",  "じょ": "jo",
    "びゃ": "bya", "びゅ": "byu", "びょ": "byo",
    "ぴゃ": "pya", "ぴゅ": "pyu", "ぴょ": "pyo",
    "ふぁ": "fa",  "ふぃ": "fi",  "ふぇ": "fe", "ふぉ": "fo",
    "てぃ": "ti",  "でぃ": "di",  "しぇ": "she", "じぇ": "je", "ちぇ": "che",
}

HIRA_MONO_ROMAJI = {
    "あ": "a", "い": "i", "う": "u", "え": "e", "お": "o",
    "か": "ka", "き": "ki", "く": "ku", "け": "ke", "こ": "ko",
    "さ": "sa", "し": "shi", "す": "su", "せ": "se", "そ": "so",
    "た": "ta", "ち": "chi", "つ": "tsu", "て": "te", "と": "to",
    "な": "na", "に": "ni", "ぬ": "nu", "ね": "ne", "の": "no",
    "は": "ha", "ひ": "hi", "ふ": "fu", "へ": "he", "ほ": "ho",
    "ま": "ma", "み": "mi", "む": "mu", "め": "me", "も": "mo",
    "や": "ya", "ゆ": "yu", "よ": "yo",
    "ら": "ra", "り": "ri", "る": "ru", "れ": "れ", "ろ": "ro",
    "わ": "wa", "ゐ": "i", "ゑ": "e", "を": "o", "ん": "n",
    "が": "ga", "ぎ": "gi", "ぐ": "gu", "げ": "ge", "ご": "go",
    "ざ": "za", "じ": "ji", "ず": "zu", "ぜ": "ze", "ぞ": "zo",
    "だ": "da", "ぢ": "ji", "づ": "zu", "で": "de", "ど": "do",
    "ば": "ba", "び": "bi", "ぶ": "bu", "べ": "be", "ぼ": "bo",
    "ぱ": "pa", "ぴ": "pi", "ぷ": "pu", "ぺ": "pe", "ぽ": "po",
    "ゔ": "vu", "ぁ": "a", "ぃ": "i", "ぅ": "u", "ぇ": "e", "ぉ": "o",
    "ゃ": "ya", "ゅ": "yu", "ょ": "yo",
}
HIRA_MONO_ROMAJI["れ"] = "re"


def strip_furigana(text: str) -> str:
    return FURIGANA_PAIR_RE.sub(r"\1", text)


def expand_furigana(text: str) -> str:
    return FURIGANA_PAIR_RE.sub(r"\2", text)


def normalize_vocab_surface(text: str) -> str:
    return text.replace("～", "").replace("〜", "").strip()


def kata_to_hira(text: str) -> str:
    out: list[str] = []
    for ch in text:
        code = ord(ch)
        if 0x30A1 <= code <= 0x30F6:
            out.append(chr(code - 0x60))
        elif ch == "ー":
            prev = out[-1] if out else ""
            out.append(VOWEL_OF_HIRA.get(prev, ""))
        else:
            out.append(ch)
    return "".join(out)


def hira_to_romaji(hira: str) -> str:
    s = kata_to_hira(hira)
    out: list[str] = []
    i = 0
    n = len(s)
    while i < n:
        if s[i] == "っ":
            nxt_rom = ""
            if i + 2 < n and s[i + 1 : i + 3] in HIRA_DIGRAPH_ROMAJI:
                nxt_rom = HIRA_DIGRAPH_ROMAJI[s[i + 1 : i + 3]]
            elif i + 1 < n and s[i + 1] in HIRA_MONO_ROMAJI:
                nxt_rom = HIRA_MONO_ROMAJI[s[i + 1]]
            if nxt_rom and nxt_rom[0].isalpha() and nxt_rom[0] not in "aeiou":
                out.append(nxt_rom[0])
            i += 1
            continue
        if i + 1 < n and s[i : i + 2] in HIRA_DIGRAPH_ROMAJI:
            out.append(HIRA_DIGRAPH_ROMAJI[s[i : i + 2]])
            i += 2
            continue
        if s[i] in HIRA_MONO_ROMAJI:
            out.append(HIRA_MONO_ROMAJI[s[i]])
            i += 1
            continue
        out.append(s[i])
        i += 1
    return "".join(out)


def compute_vocab_lesson_band(lesson: int, source_file: str) -> tuple[int, int]:
    if lesson > 0:
        return lesson, lesson
    if "Beginner/" in source_file:
        return 1, 25
    if "52-53.pdf" in source_file or "56-57.pdf" in source_file:
        return 26, 35
    return 36, 50


def compute_slide_lesson_band(lesson: int | None, source_file: str) -> tuple[int, int]:
    if isinstance(lesson, int) and lesson > 0:
        return lesson, lesson
    if "Beginner/" in source_file:
        return 1, 25
    if "自動詞" in source_file or "他動詞" in source_file or "とばたら" in source_file:
        return 26, 35
    return 36, 50
