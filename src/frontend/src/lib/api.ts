import type {
  CasualConversation,
  ChatResponse,
  CustomItem,
  FocusTopic,
  GrammarQuestion,
  LangMode,
  ListeningDrill,
  PersonalMistake,
  PrefsMap,
  ProgressItem,
  ReadingPassage,
  SlideCard,
  TransitivityPair,
  TranslationOverride,
  TranslationOverridesMap,
  UpsertCustomItemRequest,
  VocabItem,
} from '../types';

export const api = {
  loadDatasets,
  getPrefs: () => getJSON<PrefsMap>('/api/prefs').catch(() => ({} as PrefsMap)),
  setPrefs: (prefs: PrefsMap) => postJSON<PrefsMap>('/api/prefs', prefs).catch(() => prefs),
  getProgress: () => getJSON<ProgressItem[]>('/api/progress').catch(() => []),
  recordProgress: (item_id: string, item_type: string, correct: boolean, starred?: boolean) =>
    postJSON<ProgressItem>('/api/progress', { item_id, item_type, correct, starred }),
  getFocusTopics: () => getJSON<FocusTopic[]>('/api/focus-topics').catch(() => []),
  pinFocusTopic: (tag: string, pinned: boolean) => postJSON<FocusTopic[]>('/api/focus-topics/pin', { tag, pinned }),
  upsertFocusTopic: (topic: Partial<FocusTopic> & { tag: string }) => postJSON<FocusTopic>('/api/focus-topics', topic),
  getCustomItems: () => getJSON<CustomItem[]>('/api/custom-items').catch(() => []),
  upsertCustomItem: (item: UpsertCustomItemRequest) => postJSON<CustomItem>('/api/custom-items', item),
  deleteCustomItem: (id: string) => fetch(`/api/custom-items/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getTranslations: () =>
    getJSON<TranslationOverridesMap>('/api/translations').catch(() => ({} as TranslationOverridesMap)),
  saveTranslation: (target_key: string, en: string, zh: string) =>
    postJSON<TranslationOverride>('/api/translations', { target_key, en, zh }),
  chat: (question: string, lang: LangMode) => postJSON<ChatResponse>('/api/chat', { question, lang }),
};

export interface LoadedDatasets {
  vocab: VocabItem[];
  grammar: GrammarQuestion[];
  slides: SlideCard[];
  listening: ListeningDrill[];
  readings: ReadingPassage[];
  casual: CasualConversation[];
  mistakes: PersonalMistake[];
  transitivity: TransitivityPair[];
  kanjiReadings: Record<string, string>;
}

async function getJSON<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}`);
  return res.json();
}

async function postJSON<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}`);
  return res.json();
}

async function loadDatasets(): Promise<LoadedDatasets> {
  const [vocab, grammar, slides, listening, readings, casual, mistakes, transitivity, kanjiReadings] =
    await Promise.all([
      getJSON<VocabItem[]>('/data/extracted/vocabulary.json'),
      getJSON<GrammarQuestion[]>('/data/extracted/grammar_questions.json'),
      getJSON<SlideCard[]>('/data/extracted/slides.json'),
      getJSON<ListeningDrill[]>('/data/extracted/listening_drills.json'),
      getJSON<ReadingPassage[]>('/data/extracted/readings.json'),
      getJSON<CasualConversation[]>('/data/extracted/casual_conversations.json'),
      getJSON<PersonalMistake[]>('/data/extracted/personal_mistakes.json'),
      getJSON<TransitivityPair[]>('/data/extracted/transitivity_pairs.json'),
      getJSON<Record<string, string>>('/data/extracted/kanji_readings.json').catch(
        () => ({} as Record<string, string>)
      ),
    ]);
  return { vocab, grammar, slides, listening, readings, casual, mistakes, transitivity, kanjiReadings };
}
