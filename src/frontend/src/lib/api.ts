import type {
  AuthStatusResponse,
  AuthUser,
  CasualConversation,
  ChatResponse,
  CustomItem,
  FocusTopic,
  GrammarQuestion,
  LangMode,
  ListeningDrill,
  MergeProgressRequest,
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

const GUEST_PREFS_KEY = 'nihongo_dojo_guest_prefs';
const GUEST_PROGRESS_KEY = 'nihongo_dojo_guest_progress';
const GUEST_TOPICS_KEY = 'nihongo_dojo_guest_focus_topics';
const GUEST_CUSTOM_KEY = 'nihongo_dojo_guest_custom_items';
const GUEST_TRANSLATIONS_KEY = 'nihongo_dojo_guest_translations';
const VISITOR_GEMINI_KEY = 'nihongo_dojo_visitor_gemini_key';

const DEFAULT_GUEST_TOPICS: FocusTopic[] = [
  {
    tag: '自動詞 vs 他動詞',
    label_en: 'Intransitive vs. Transitive (自動詞 / 他動詞)',
    label_zh: '自动词 vs 他动词（が / を）',
    description_en: '20 verb pairs + が/を & ～ています/～てあります drills from your class handouts.',
    description_zh: '课堂讲义的20组自他动词配对，专攻 が/を 与 ～ています/～てあります。',
    pinned: true,
    priority: 100,
    updated_at: '',
  },
  {
    tag: 'ように vs ために',
    label_en: 'ように vs. ために (Purpose & Goals)',
    label_zh: 'ように vs ために（目的与目标）',
    description_en: 'L36 & L42 slides + Worksheet 42 volitional vs. non-volitional drills.',
    description_zh: '第36与42课幻灯片及练习纸：意志动词 vs 无意志动词辨析。',
    pinned: false,
    priority: 90,
    updated_at: '',
  },
  {
    tag: '尊敬語 vs 謙譲語',
    label_en: 'Keigo: 尊敬語 / 謙譲語 / 二重敬語',
    label_zh: '敬语：尊敬语、谦让语与二重敬语',
    description_en: 'L49–L50 Keigo forms and ICLS handout restriction rules.',
    description_zh: '第49–50课敬语变形与 ICLS 讲义禁止规则。',
    pinned: false,
    priority: 80,
    updated_at: '',
  },
  {
    tag: 'と・ば・たら',
    label_en: 'Conditionals: と・ば・たら・なら',
    label_zh: '条件句：と・ば・たら・なら',
    description_en: 'L23, L25, L35 conditional distinctions & intentional B-clause traps.',
    description_zh: '第23、25、35课条件句区别及后项意志表达限制。',
    pinned: false,
    priority: 70,
    updated_at: '',
  },
  {
    tag: 'particles',
    label_en: 'Core Particles (は / が / に / で / を / へ)',
    label_zh: '核心助词（は / が / に / で / を / へ）',
    description_en: 'Particle contrast drills sourced from your verified homework & 問題.',
    description_zh: '精选自手写作业与教材问题的助词对比训练。',
    pinned: false,
    priority: 60,
    updated_at: '',
  },
  {
    tag: '受身・使役',
    label_en: 'Passive & Causative (受身 / 使役)',
    label_zh: '被动态与使役态（受身 / 使役）',
    description_en: 'L37 Passive & L48 Causative forms and particle markers.',
    description_zh: '第37课被动态与第48课使役态的变形与助词。',
    pinned: false,
    priority: 50,
    updated_at: '',
  },
];

let isAuthenticatedSession = false;

export const api = {
  loadDatasets,
  getAuthStatus,
  registerUser,
  loginUser,
  changePassword,
  logout,
  mergeGuestToAccountIfPresent,
  getVisitorGeminiKey,
  setVisitorGeminiKey,
  getMistakes: () =>
    isAuthenticatedSession ? getJSON<PersonalMistake[]>('/api/mistakes').catch(() => []) : Promise.resolve([]),
  getPrefs,
  setPrefs,
  getProgress,
  recordProgress,
  getFocusTopics,
  pinFocusTopic,
  upsertFocusTopic,
  getCustomItems,
  upsertCustomItem,
  deleteCustomItem,
  getTranslations,
  saveTranslation,
  chat: (question: string, lang: LangMode) => {
    const visitorKey = getVisitorGeminiKey();
    return postJSON<ChatResponse>('/api/chat', {
      question,
      lang,
      ...(visitorKey ? { gemini_api_key: visitorKey } : {}),
    });
  },
};

export interface LoadedDatasets {
  vocab: VocabItem[];
  grammar: GrammarQuestion[];
  slides: SlideCard[];
  listening: ListeningDrill[];
  readings: ReadingPassage[];
  casual: CasualConversation[];
  transitivity: TransitivityPair[];
  kanjiReadings: Record<string, string>;
}

function readLocalJSON<T>(key: string, fallback: T): T {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalJSON(key: string, val: unknown): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(val));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function clearGuestStorage(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(GUEST_PREFS_KEY);
    localStorage.removeItem(GUEST_PROGRESS_KEY);
    localStorage.removeItem(GUEST_TOPICS_KEY);
    localStorage.removeItem(GUEST_CUSTOM_KEY);
    localStorage.removeItem(GUEST_TRANSLATIONS_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getVisitorGeminiKey(): string {
  try {
    return (typeof localStorage !== 'undefined' ? localStorage.getItem(VISITOR_GEMINI_KEY) : '')?.trim() || '';
  } catch {
    return '';
  }
}

export function setVisitorGeminiKey(key: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const trimmed = key.trim();
    if (trimmed) {
      localStorage.setItem(VISITOR_GEMINI_KEY, trimmed);
    } else {
      localStorage.removeItem(VISITOR_GEMINI_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

async function extractErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { messages?: { message?: string }[]; error?: string };
    return body.messages?.[0]?.message || body.error || fallback;
  } catch {
    return fallback;
  }
}

async function getJSON<T>(url: string): Promise<T> {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(await extractErrorMessage(res, `HTTP ${res.status} on ${url}`));
  return res.json();
}

async function postJSON<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(await extractErrorMessage(res, `HTTP ${res.status} on ${url}`));
  return res.json();
}

async function getAuthStatus(): Promise<AuthStatusResponse> {
  try {
    const status = await getJSON<AuthStatusResponse>('/api/auth/me');
    isAuthenticatedSession = Boolean(status.authenticated && status.user);
    return status;
  } catch {
    isAuthenticatedSession = false;
    return { authenticated: false };
  }
}

async function registerUser(username: string, password: string): Promise<AuthUser> {
  const user = await postJSON<AuthUser>('/api/auth/register', { username, password });
  isAuthenticatedSession = true;
  await mergeGuestToAccountIfPresent();
  return user;
}

async function loginUser(username: string, password: string): Promise<AuthUser> {
  const user = await postJSON<AuthUser>('/api/auth/login', { username, password });
  isAuthenticatedSession = true;
  await mergeGuestToAccountIfPresent();
  return user;
}

async function changePassword(current_password: string, new_password: string): Promise<void> {
  await postJSON('/api/auth/password', { current_password, new_password });
}

async function logout(): Promise<void> {
  try {
    await postJSON('/api/auth/logout');
  } finally {
    isAuthenticatedSession = false;
  }
}

async function mergeGuestToAccountIfPresent(): Promise<boolean> {
  if (!isAuthenticatedSession || typeof localStorage === 'undefined') return false;
  const progress = readLocalJSON<ProgressItem[]>(GUEST_PROGRESS_KEY, []);
  const customItems = readLocalJSON<CustomItem[]>(GUEST_CUSTOM_KEY, []);
  const translations = readLocalJSON<TranslationOverridesMap>(GUEST_TRANSLATIONS_KEY, {});
  const topics = readLocalJSON<FocusTopic[] | null>(GUEST_TOPICS_KEY, null);
  const prefs = readLocalJSON<PrefsMap>(GUEST_PREFS_KEY, {});

  const pinnedTags = topics
    ? topics.filter((t) => t.pinned && t.tag !== '自動詞 vs 他動詞').map((t) => t.tag)
    : [];

  const hasData =
    progress.length > 0 ||
    customItems.length > 0 ||
    Object.keys(translations).length > 0 ||
    pinnedTags.length > 0 ||
    Object.keys(prefs).length > 0;

  if (!hasData) return false;

  const payload: MergeProgressRequest = {
    progress,
    custom_items: customItems,
    translations,
    pinned_tags: pinnedTags,
    prefs,
  };
  await postJSON('/api/progress/merge', payload);
  clearGuestStorage();
  return true;
}

async function getPrefs(): Promise<PrefsMap> {
  if (!isAuthenticatedSession) {
    return readLocalJSON<PrefsMap>(GUEST_PREFS_KEY, {});
  }
  return getJSON<PrefsMap>('/api/prefs').catch(() => ({} as PrefsMap));
}

async function setPrefs(patch: PrefsMap): Promise<PrefsMap> {
  if (!isAuthenticatedSession) {
    const merged = { ...readLocalJSON<PrefsMap>(GUEST_PREFS_KEY, {}), ...patch };
    writeLocalJSON(GUEST_PREFS_KEY, merged);
    return merged;
  }
  return postJSON<PrefsMap>('/api/prefs', patch).catch(() => patch);
}

async function getProgress(): Promise<ProgressItem[]> {
  if (!isAuthenticatedSession) {
    return readLocalJSON<ProgressItem[]>(GUEST_PROGRESS_KEY, []);
  }
  return getJSON<ProgressItem[]>('/api/progress').catch(() => []);
}

async function recordProgress(
  item_id: string,
  item_type: string,
  correct: boolean,
  starred?: boolean
): Promise<ProgressItem> {
  if (!isAuthenticatedSession) {
    const all = readLocalJSON<ProgressItem[]>(GUEST_PROGRESS_KEY, []);
    const existing = all.find((p) => p.item_id === item_id);
    const cur: ProgressItem = existing
      ? { ...existing }
      : {
          item_id,
          item_type,
          bucket: 'new',
          correct_count: 0,
          wrong_count: 0,
          starred: false,
          last_seen_at: '',
        };
    if (typeof starred === 'boolean') {
      cur.starred = starred;
    } else if (correct) {
      cur.correct_count++;
      if (cur.bucket === 'shaky') {
        cur.bucket = 'learning';
      } else if (cur.correct_count >= 3 && cur.correct_count > cur.wrong_count) {
        cur.bucket = 'solid';
      } else {
        cur.bucket = 'learning';
      }
    } else {
      cur.wrong_count++;
      cur.bucket = 'shaky';
    }
    cur.last_seen_at = new Date().toISOString();
    const next = [cur, ...all.filter((p) => p.item_id !== item_id)];
    writeLocalJSON(GUEST_PROGRESS_KEY, next);
    return cur;
  }
  return postJSON<ProgressItem>('/api/progress', { item_id, item_type, correct, starred });
}

function sortGuestTopics(topics: FocusTopic[]): FocusTopic[] {
  return [...topics].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.priority !== b.priority) return b.priority - a.priority;
    return a.tag.localeCompare(b.tag);
  });
}

async function getFocusTopics(): Promise<FocusTopic[]> {
  if (!isAuthenticatedSession) {
    const stored = readLocalJSON<FocusTopic[] | null>(GUEST_TOPICS_KEY, null);
    return sortGuestTopics(stored && stored.length > 0 ? stored : DEFAULT_GUEST_TOPICS);
  }
  return getJSON<FocusTopic[]>('/api/focus-topics').catch(() => DEFAULT_GUEST_TOPICS);
}

async function pinFocusTopic(tag: string, pinned: boolean): Promise<FocusTopic[]> {
  if (!isAuthenticatedSession) {
    const current = await getFocusTopics();
    const next = sortGuestTopics(
      current.map((t) => (t.tag === tag ? { ...t, pinned, updated_at: new Date().toISOString() } : t))
    );
    writeLocalJSON(GUEST_TOPICS_KEY, next);
    return next;
  }
  return postJSON<FocusTopic[]>('/api/focus-topics/pin', { tag, pinned });
}

async function upsertFocusTopic(topic: Partial<FocusTopic> & { tag: string }): Promise<FocusTopic> {
  if (!isAuthenticatedSession) {
    const current = await getFocusTopics();
    const now = new Date().toISOString();
    const saved: FocusTopic = {
      tag: topic.tag,
      label_en: topic.label_en || topic.tag,
      label_zh: topic.label_zh || topic.tag,
      description_en: topic.description_en || '',
      description_zh: topic.description_zh || '',
      pinned: Boolean(topic.pinned),
      priority: topic.priority ?? 50,
      updated_at: now,
    };
    const next = sortGuestTopics([saved, ...current.filter((t) => t.tag !== saved.tag)]);
    writeLocalJSON(GUEST_TOPICS_KEY, next);
    return saved;
  }
  return postJSON<FocusTopic>('/api/focus-topics', topic);
}

async function getCustomItems(): Promise<CustomItem[]> {
  if (!isAuthenticatedSession) {
    return readLocalJSON<CustomItem[]>(GUEST_CUSTOM_KEY, []);
  }
  return getJSON<CustomItem[]>('/api/custom-items').catch(() => []);
}

async function upsertCustomItem(item: UpsertCustomItemRequest): Promise<CustomItem> {
  if (!isAuthenticatedSession) {
    const current = readLocalJSON<CustomItem[]>(GUEST_CUSTOM_KEY, []);
    const saved: CustomItem = {
      id: item.id || `custom-${Date.now()}`,
      kind: item.kind || 'vocab',
      lesson: item.lesson ?? 0,
      jp: item.jp,
      furigana: item.furigana || '',
      romaji: item.romaji || '',
      en: item.en || '',
      zh: item.zh || '',
      notes: item.notes || '',
      tags: item.tags || [],
      created_at: item.created_at || new Date().toISOString(),
    };
    writeLocalJSON(GUEST_CUSTOM_KEY, [saved, ...current.filter((c) => c.id !== saved.id)]);
    return saved;
  }
  return postJSON<CustomItem>('/api/custom-items', item);
}

async function deleteCustomItem(id: string): Promise<void> {
  if (!isAuthenticatedSession) {
    const current = readLocalJSON<CustomItem[]>(GUEST_CUSTOM_KEY, []);
    writeLocalJSON(
      GUEST_CUSTOM_KEY,
      current.filter((c) => c.id !== id)
    );
    return;
  }
  await fetch(`/api/custom-items/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  });
}

async function getTranslations(): Promise<TranslationOverridesMap> {
  if (!isAuthenticatedSession) {
    return readLocalJSON<TranslationOverridesMap>(GUEST_TRANSLATIONS_KEY, {});
  }
  return getJSON<TranslationOverridesMap>('/api/translations').catch(() => ({} as TranslationOverridesMap));
}

async function saveTranslation(target_key: string, en: string, zh: string): Promise<TranslationOverride> {
  if (!isAuthenticatedSession) {
    const current = readLocalJSON<TranslationOverridesMap>(GUEST_TRANSLATIONS_KEY, {});
    const saved: TranslationOverride = {
      target_key,
      en,
      zh,
      updated_at: new Date().toISOString(),
    };
    writeLocalJSON(GUEST_TRANSLATIONS_KEY, { ...current, [target_key]: saved });
    return saved;
  }
  return postJSON<TranslationOverride>('/api/translations', { target_key, en, zh });
}

async function loadDatasets(): Promise<LoadedDatasets> {
  const [vocab, grammar, slides, listening, readings, casual, transitivity, kanjiReadings] = await Promise.all([
    getJSON<VocabItem[]>('/data/extracted/vocabulary.json'),
    getJSON<GrammarQuestion[]>('/data/extracted/grammar_questions.json'),
    getJSON<SlideCard[]>('/data/extracted/slides.json'),
    getJSON<ListeningDrill[]>('/data/extracted/listening_drills.json'),
    getJSON<ReadingPassage[]>('/data/extracted/readings.json'),
    getJSON<CasualConversation[]>('/data/extracted/casual_conversations.json'),
    getJSON<TransitivityPair[]>('/data/extracted/transitivity_pairs.json'),
    getJSON<Record<string, string>>('/data/extracted/kanji_readings.json').catch(
      () => ({} as Record<string, string>)
    ),
  ]);
  return { vocab, grammar, slides, listening, readings, casual, transitivity, kanjiReadings };
}
