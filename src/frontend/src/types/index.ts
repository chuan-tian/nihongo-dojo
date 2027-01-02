import type { components } from './api.gen';

export type ThemeMode = 'matcha' | 'dark';
export type LangMode = 'en' | 'zh';
export type FuriganaMode = 'on' | 'peek' | 'off';

// Reuse canonical OpenAPI-generated models directly (single source of truth)
export type AuthUser = components['schemas']['AuthUser'];
export type AuthStatusResponse = components['schemas']['AuthStatusResponse'];
export type MergeProgressRequest = components['schemas']['MergeProgressRequest'];
export type PersonalMistake = components['schemas']['PersonalMistake'];
export type ProgressItem = components['schemas']['ProgressItem'];
export type FocusTopic = components['schemas']['FocusTopic'];
export type CustomItem = components['schemas']['CustomItem'];
export type UpsertCustomItemRequest = components['schemas']['UpsertCustomItemRequest'];
export type TranslationOverride = components['schemas']['TranslationOverride'];
export type TranslationOverridesMap = components['schemas']['TranslationOverridesMap'];
export type PrefsMap = components['schemas']['PrefsMap'];
export type SlideIndexItem = components['schemas']['SlideIndexItem'];
export type VocabIndexItem = components['schemas']['VocabIndexItem'];
export type ChatResponse = components['schemas']['ChatResponse'];

export interface VocabItem {
  id: string;
  lesson: number;
  lesson_min?: number;
  lesson_max?: number;
  section: string;
  kana: string;
  kanji: string | null;
  furigana: string;
  dictionary_form: string | null;
  romaji: string;
  pos: string;
  transitivity: {
    kind: 'intransitive' | 'transitive';
    pair_id: string | null;
    pair_word: string | null;
    typical_particle: string;
  } | null;
  meaning_en: string;
  meaning_zh: string;
  accepted_en: string[];
  accepted_zh: string[];
  particle_hint: string | null;
  tags: string[];
  example_jp: string | null;
  example_en: string | null;
  example_zh: string | null;
  audio_path: string | null;
  source_file: string;
}

export interface GrammarQuestion {
  id: string;
  lesson: number;
  question_type: string;
  prompt_jp: string;
  prompt_en: string;
  prompt_zh: string;
  options: string[];
  correct_index: number;
  correct_answer: string;
  explanation_en: string;
  explanation_zh: string;
  tags: string[];
  related_slide_ids: string[];
  source_type: string;
  source_file: string;
}

export interface SlideCard extends SlideIndexItem {
  lesson: number | null;
  level: string;
  category: string;
}

export interface ListeningTurn {
  speaker: string;
  gender: 'male' | 'female';
  jp: string;
  furigana: string;
  en: string;
  zh: string;
}

export interface ListeningDrill {
  id: string;
  lesson: number;
  track_label: string;
  drill_type: string;
  turns: ListeningTurn[];
  statement_jp: string | null;
  statement_furigana: string | null;
  statement_en: string | null;
  statement_zh: string | null;
  question_jp: string;
  options: string[];
  correct_index: number;
  explanation_en: string;
  explanation_zh: string;
  audio_path: string | null;
  source_file: string;
}

export interface ReadingPassage {
  id: string;
  lesson_min: number;
  lesson_max: number;
  level: string;
  title_jp: string;
  title_en: string;
  title_zh: string;
  grammar_focus: string[];
  sentences: {
    jp: string;
    furigana: string;
    en: string;
    zh: string;
    audio_path?: string | null;
  }[];
  key_vocab: { word: string; furigana: string; en: string; zh: string }[];
  questions: {
    question_jp: string;
    question_en: string;
    question_zh: string;
    options: string[];
    correct_index: number;
    explanation_en: string;
    explanation_zh: string;
  }[];
  audio_path: string | null;
}

export interface CasualConversation {
  id: string;
  category: string;
  title_jp: string;
  title_en: string;
  title_zh: string;
  scenario_en: string;
  scenario_zh: string;
  register_note_en: string;
  register_note_zh: string;
  difficulty: string;
  tags: string[];
  voice_engine?: string;
  turns: {
    speaker: string;
    gender: 'male' | 'female';
    jp: string;
    furigana: string;
    en: string;
    zh: string;
    textbook_equivalent_jp: string;
    casual_nuance_en: string;
    casual_nuance_zh: string;
    audio_path?: string | null;
  }[];
  key_phrases: {
    phrase_jp: string;
    furigana: string;
    en: string;
    zh: string;
    usage_tip_en: string;
    usage_tip_zh: string;
  }[];
  audio_path: string | null;
}

export interface TransitivityPair {
  intransitive_kanji: string;
  intransitive_kana: string;
  intransitive_dict: string;
  intransitive_lesson: number;
  intransitive_particle: string;
  transitive_kanji: string;
  transitive_kana: string;
  transitive_dict: string;
  transitive_lesson: number;
  transitive_particle: string;
  example_intransitive_jp: string;
  example_transitive_jp: string;
  meaning_en: string;
  meaning_zh: string;
}
