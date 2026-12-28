import MiniSearch from 'minisearch';
import { toHiragana } from 'wanakana';
import type { SlideCard, VocabItem } from '../types';

export const FURIGANA_PAIR_RE = /([0-9０-９\u4e00-\u9fff々ヶ〆]+)\[([^\[\]]+)\]/g;

const STRIP_PUNCT_RE = /[\s\-_～〜・、。！？!?'"()（）[\]「」『』/／]/g;
const OPTIONAL_BRACKET_RE = /[[［][^\]］]*[\]］]/g;
const PURE_HIRA_RE = /^[\u3040-\u309f0-9]+$/;
const HAS_KANJI_RE = /[\u4e00-\u9fff々ヶ〆]/;

const VOWEL_AFTER_HIRA: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const ch of 'あかさたなはまやらわがざだばぱゃぁ') map[ch] = 'あ';
  for (const ch of 'いきしちにひみりぎじぢびぴぃ') map[ch] = 'い';
  for (const ch of 'うくすつぬふむゆるぐずづぶぷぅゅ') map[ch] = 'う';
  for (const ch of 'えけせてねへめれげぜでべぺぇ') map[ch] = 'い';
  for (const ch of 'おこそとのほもよろをごぞどぼぽぉょ') map[ch] = 'う';
  return map;
})();

export interface KanjiReplacer {
  sortedKeys: string[];
  map: Record<string, string>;
}

export interface NormalizedQuery {
  raw: string;
  lower: string;
  hira: string;
  skel: string;
  isPureJapaneseReading: boolean;
  isAsciiInput: boolean;
}

export interface UnifiedSearchEngine {
  searchVocab: (rawQuery: string, limit?: number) => VocabItem[];
  searchSlides: (rawQuery: string, limit?: number) => SlideCard[];
  normalize: (rawQuery: string) => NormalizedQuery;
}

interface IndexedVocab {
  item: VocabItem;
  readingHira: string;
  readingNoOptHira: string;
  readingSkel: string;
  readingNoOptSkel: string;
  dictHira: string;
  tagsHira: string;
  cleanKanji: string;
}

interface IndexedSlide {
  item: SlideCard;
  tagsHira: string[];
  titleHira: string;
  patternsHira: string;
  bodyHira: string;
  bodySkel: string;
}

interface MiniSearchVocabDoc {
  id: string;
  meaning_en: string;
  meaning_zh: string;
  tagsText: string;
}

/** Converts full-width ASCII to half-width and Katakana + ー to Hiragana. */
export function kataToHira(input: string): string {
  let half = '';
  for (const ch of input) {
    const code = ch.charCodeAt(0);
    if (code >= 0xff01 && code <= 0xff5e) {
      half += String.fromCharCode(code - 0xfee0);
    } else {
      half += ch;
    }
  }
  const out: string[] = [];
  for (const ch of half) {
    const code = ch.charCodeAt(0);
    if (code >= 0x30a1 && code <= 0x30f6) {
      out.push(String.fromCharCode(code - 0x60));
    } else if (ch === 'ー') {
      const prev = out.length > 0 ? out[out.length - 1] : '';
      out.push(VOWEL_AFTER_HIRA[prev] || '');
    } else {
      out.push(ch);
    }
  }
  return out.join('');
}

/** Canonicalizes Hiragana o/e long-vowel spelling variants (おお->おう, ええ->えい) so koohii === kouhii === コーヒー. */
export function canonicalizeLongVowelSpelling(hira: string): string {
  const chars = Array.from(hira);
  const out: string[] = [];
  for (const ch of chars) {
    const prev = out.length > 0 ? out[out.length - 1] : '';
    if (prev) {
      const pv = VOWEL_AFTER_HIRA[prev];
      if (pv === 'う' && ch === 'お') {
        out.push('う');
        continue;
      }
      if (pv === 'い' && ch === 'え') {
        out.push('い');
        continue;
      }
    }
    out.push(ch);
  }
  return out.join('');
}

/** Collapses Japanese long vowels so omitted long-vowel queries (e.g. "kohi" vs "コーヒー") match identically. */
export function collapseLongVowels(hira: string): string {
  const chars = Array.from(hira);
  const out: string[] = [];
  for (const ch of chars) {
    const prev = out.length > 0 ? out[out.length - 1] : '';
    if (prev) {
      const pv = VOWEL_AFTER_HIRA[prev];
      if (pv === 'う' && (ch === 'う' || ch === 'お')) continue;
      if (pv === 'い' && (ch === 'い' || ch === 'え')) continue;
      if (pv === 'あ' && ch === 'あ') continue;
    }
    out.push(ch);
  }
  return out.join('');
}

export function buildKanjiReplacer(
  vocab: VocabItem[],
  kanjiReadings: Record<string, string>
): KanjiReplacer {
  const map: Record<string, string> = { ...kanjiReadings };
  for (const v of vocab) {
    const cleanKana = kataToHira(v.kana.replace(STRIP_PUNCT_RE, ''));
    if (v.kanji) {
      const cleanKanji = v.kanji.replace(STRIP_PUNCT_RE, '');
      if (cleanKanji && HAS_KANJI_RE.test(cleanKanji) && !map[cleanKanji]) {
        map[cleanKanji] = cleanKana;
      }
    }
    for (const m of v.furigana.matchAll(FURIGANA_PAIR_RE)) {
      const surf = m[1];
      const rd = kataToHira(m[2]);
      if (surf && rd && !map[surf]) {
        map[surf] = rd;
      }
    }
  }
  const sortedKeys = Object.keys(map).sort((a, b) => b.length - a.length);
  return { sortedKeys, map };
}

function replaceKnownKanji(text: string, replacer?: KanjiReplacer): string {
  if (!replacer || !HAS_KANJI_RE.test(text)) return text;
  let cur = text;
  if (replacer.map[cur]) return replacer.map[cur];
  for (const key of replacer.sortedKeys) {
    if (cur.includes(key)) {
      cur = cur.split(key).join(replacer.map[key]);
      if (!HAS_KANJI_RE.test(cur)) break;
    }
  }
  return cur;
}

/** Converts ANY query (Kanji, Hiragana, Katakana, or Romaji) into a unified canonical reading. */
export function normalizeQuery(rawInput: string, replacer?: KanjiReplacer): NormalizedQuery {
  const raw = rawInput.trim();
  const lower = raw.toLowerCase();
  const isAsciiInput = /^[a-z0-9\s\-']+$/i.test(raw);

  let s = kataToHira(raw).toLowerCase().replace(STRIP_PUNCT_RE, '');
  s = replaceKnownKanji(s, replacer);

  if (/[a-z]/.test(s)) {
    let rom = s.replace(/m([bpm])/g, 'n$1');
    rom = toHiragana(rom);
    if (rom.endsWith('n')) {
      rom = rom.slice(0, -1) + 'ん';
    }
    s = kataToHira(rom);
  }

  s = canonicalizeLongVowelSpelling(s);
  const isPureJapaneseReading = s.length > 0 && PURE_HIRA_RE.test(s);
  const skel = isPureJapaneseReading ? collapseLongVowels(s) : '';

  return { raw, lower, hira: s, skel, isPureJapaneseReading, isAsciiInput };
}

/** Shared written-answer check for VocabTrainer (accepts Romaji, Hepburn variants, Hiragana, Katakana, or Kanji). */
export function matchesVocabWrittenAnswer(typedInput: string, target: VocabItem): boolean {
  const q = normalizeQuery(typedInput);
  if (!q.raw) return false;

  const rawClean = q.lower.replace(STRIP_PUNCT_RE, '');
  const kanjiClean = (target.kanji || '').toLowerCase().replace(OPTIONAL_BRACKET_RE, '').replace(STRIP_PUNCT_RE, '');
  const dictClean = (target.dictionary_form || '').toLowerCase().replace(STRIP_PUNCT_RE, '');
  const romajiClean = target.romaji.toLowerCase().replace(STRIP_PUNCT_RE, '');

  const targetHira = canonicalizeLongVowelSpelling(kataToHira(target.kana.replace(STRIP_PUNCT_RE, '')));
  const targetNoOptHira = canonicalizeLongVowelSpelling(
    kataToHira(target.kana.replace(OPTIONAL_BRACKET_RE, '').replace(STRIP_PUNCT_RE, ''))
  );

  return (
    rawClean === romajiClean ||
    (kanjiClean !== '' && rawClean === kanjiClean) ||
    (dictClean !== '' && rawClean === dictClean) ||
    (q.hira !== '' && (q.hira === targetHira || q.hira === targetNoOptHira))
  );
}

export function createUnifiedSearchEngine(
  vocab: VocabItem[],
  slides: SlideCard[],
  kanjiReadings: Record<string, string>
): UnifiedSearchEngine {
  const replacer = buildKanjiReplacer(vocab, kanjiReadings);

  const indexedVocab: IndexedVocab[] = vocab.map((v) => {
    const readingHira = canonicalizeLongVowelSpelling(kataToHira(v.kana.replace(STRIP_PUNCT_RE, '')));
    const noOptRaw = v.kana.replace(OPTIONAL_BRACKET_RE, '');
    const readingNoOptHira = canonicalizeLongVowelSpelling(kataToHira(noOptRaw.replace(STRIP_PUNCT_RE, '')));
    const readingSkel = collapseLongVowels(readingHira);
    const readingNoOptSkel = collapseLongVowels(readingNoOptHira);
    const dictHira = v.dictionary_form ? normalizeQuery(v.dictionary_form, replacer).hira : '';
    const tagsHira = v.tags.map((t) => normalizeQuery(t, replacer).hira).join(' ');
    const cleanKanji = (v.kanji || '').replace(OPTIONAL_BRACKET_RE, '').replace(STRIP_PUNCT_RE, '');
    return {
      item: v,
      readingHira,
      readingNoOptHira,
      readingSkel,
      readingNoOptSkel,
      dictHira,
      tagsHira,
      cleanKanji,
    };
  });

  const indexedSlides: IndexedSlide[] = slides.map((sl) => {
    const tagsHira = sl.grammar_tags.map((t) => normalizeQuery(t, replacer).hira);
    const titleHira = normalizeQuery(sl.title, replacer).hira;
    const patternsHira = sl.key_patterns.map((p) => normalizeQuery(p, replacer).hira).join(' ');
    const bodyHira = canonicalizeLongVowelSpelling(
      kataToHira((sl.search_hiragana || sl.raw_text).replace(STRIP_PUNCT_RE, ''))
    );
    const bodySkel = collapseLongVowels(bodyHira);
    return { item: sl, tagsHira, titleHira, patternsHira, bodyHira, bodySkel };
  });

  const vocabMiniSearch = new MiniSearch<MiniSearchVocabDoc>({
    fields: ['meaning_en', 'meaning_zh', 'tagsText'],
    storeFields: ['id'],
    searchOptions: { prefix: true, fuzzy: 0.2 },
  });
  vocabMiniSearch.addAll(
    vocab.map((v) => ({
      id: v.id,
      meaning_en: v.meaning_en,
      meaning_zh: v.meaning_zh,
      tagsText: [...v.tags, ...v.accepted_en, ...v.accepted_zh].join(' '),
    }))
  );
  const vocabById: Record<string, VocabItem> = {};
  for (const v of vocab) vocabById[v.id] = v;

  const hasJapaneseSlideHit = (hira: string, skel: string): boolean => {
    for (const s of indexedSlides) {
      if (
        s.tagsHira.some((t) => t.includes(hira)) ||
        s.titleHira.includes(hira) ||
        s.patternsHira.includes(hira) ||
        s.bodyHira.includes(hira) ||
        (skel.length >= 3 && s.bodySkel.includes(skel))
      ) {
        return true;
      }
    }
    return false;
  };

  const searchSlides = (rawQuery: string, limit = 12): SlideCard[] => {
    const q = normalizeQuery(rawQuery, replacer);
    if (!q.raw) return [];

    if (q.isPureJapaneseReading) {
      const scored: { sl: SlideCard; score: number }[] = [];
      for (const s of indexedSlides) {
        let score = 0;
        if (s.tagsHira.some((t) => t === q.hira)) score += 25;
        else if (s.tagsHira.some((t) => t.includes(q.hira))) score += 15;
        if (s.titleHira.includes(q.hira)) score += 10;
        if (s.patternsHira.includes(q.hira)) score += 8;
        if (s.bodyHira.includes(q.hira)) score += 5;
        else if (q.skel.length >= 3 && s.bodySkel.includes(q.skel)) score += 4;

        if (score > 0) scored.push({ sl: s.item, score });
      }
      scored.sort((a, b) => b.score - a.score || a.sl.id.localeCompare(b.sl.id));
      if (scored.length > 0 || !q.isAsciiInput) {
        return scored.slice(0, limit).map((x) => x.sl);
      }
    }

    const scoredMeaning: { sl: SlideCard; score: number }[] = [];
    for (const sl of slides) {
      let score = 0;
      if (sl.grammar_tags.some((t) => t.toLowerCase().includes(q.lower))) score += 12;
      if (sl.title.toLowerCase().includes(q.lower)) score += 8;
      if (sl.summary_en.toLowerCase().includes(q.lower) || sl.summary_zh.includes(q.raw)) score += 6;
      if (sl.raw_text.toLowerCase().includes(q.lower)) score += 4;
      if (score > 0) scoredMeaning.push({ sl, score });
    }
    scoredMeaning.sort((a, b) => b.score - a.score || a.sl.id.localeCompare(b.sl.id));
    return scoredMeaning.slice(0, limit).map((x) => x.sl);
  };

  const searchVocab = (rawQuery: string, limit = 20): VocabItem[] => {
    const q = normalizeQuery(rawQuery, replacer);
    if (!q.raw) return [];

    const seen = new Set<string>();
    const results: VocabItem[] = [];

    if (q.isPureJapaneseReading) {
      const cleanRaw = q.raw.replace(STRIP_PUNCT_RE, '');
      const hasRawKanji = HAS_KANJI_RE.test(cleanRaw);
      const scored: { v: VocabItem; score: number; kanjiBonus: number }[] = [];

      for (const iv of indexedVocab) {
        let score = 0;
        if (iv.readingHira === q.hira || iv.readingNoOptHira === q.hira) score = 100;
        else if (iv.dictHira && iv.dictHira === q.hira) score = 95;
        else if (q.skel.length >= 2 && (iv.readingSkel === q.skel || iv.readingNoOptSkel === q.skel)) score = 88;
        else if (iv.readingHira.startsWith(q.hira) || iv.readingNoOptHira.startsWith(q.hira)) score = 75;
        else if (iv.readingHira.includes(q.hira) || iv.readingNoOptHira.includes(q.hira)) score = 60;
        else if (iv.dictHira && iv.dictHira.includes(q.hira)) score = 55;
        else if (q.skel.length >= 3 && (iv.readingSkel.includes(q.skel) || iv.readingNoOptSkel.includes(q.skel))) score = 45;
        else if (q.hira.length >= 2 && iv.tagsHira.includes(q.hira)) score = 35;

        if (score > 0) {
          const kanjiBonus = hasRawKanji && iv.cleanKanji.includes(cleanRaw) ? 1 : 0;
          scored.push({ v: iv.item, score, kanjiBonus });
        }
      }

      scored.sort(
        (a, b) =>
          b.score - a.score ||
          b.kanjiBonus - a.kanjiBonus ||
          a.v.lesson - b.v.lesson ||
          a.v.id.localeCompare(b.v.id)
      );

      for (const s of scored) {
        seen.add(s.v.id);
        results.push(s.v);
        if (results.length >= limit) return results;
      }

      if (!q.isAsciiInput || scored.length > 0 || hasJapaneseSlideHit(q.hira, q.skel)) {
        return results;
      }

      const escaped = q.lower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const wordRe = new RegExp(`\\b${escaped}\\b`, 'i');
      for (const v of vocab) {
        if (wordRe.test(v.meaning_en) || v.accepted_en.some((e) => wordRe.test(e))) {
          results.push(v);
          if (results.length >= limit) break;
        }
      }
      return results;
    }

    for (const v of vocab) {
      if (seen.has(v.id)) continue;
      if (
        v.meaning_zh.includes(q.raw) ||
        v.accepted_zh.some((z) => z.includes(q.raw)) ||
        v.meaning_en.toLowerCase().includes(q.lower) ||
        v.accepted_en.some((e) => e.toLowerCase().includes(q.lower))
      ) {
        seen.add(v.id);
        results.push(v);
        if (results.length >= limit) return results;
      }
    }

    for (const hit of vocabMiniSearch.search(q.raw)) {
      if (!seen.has(hit.id) && vocabById[hit.id]) {
        seen.add(hit.id);
        results.push(vocabById[hit.id]);
        if (results.length >= limit) break;
      }
    }

    return results;
  };

  return {
    searchVocab,
    searchSlides,
    normalize: (q: string) => normalizeQuery(q, replacer),
  };
}
