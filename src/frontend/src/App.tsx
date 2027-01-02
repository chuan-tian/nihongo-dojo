import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Headphones,
  Home,
  KeyRound,
  LogIn,
  LogOut,
  MessageCircle,
  Moon,
  Pin,
  Plus,
  Search,
  Sparkles,
  Sun,
  Trash2,
  Zap,
} from 'lucide-react';
import { AuthModal, ChangePasswordModal } from './components/AuthModal';
import { EditTranslationModal } from './components/EditTranslationModal';
import { FuriganaText } from './components/FuriganaText';
import { KanaChartCard } from './components/KanaChartCard';
import { QuickAddModal } from './components/QuickAddModal';
import { api } from './lib/api';
import {
  inLessonRange,
  registerAudioVolumeRemoteSync,
  setAudioVolumeState,
} from './lib/studyUtils';
import { CasualHub } from './modules/CasualHub';
import { GrammarTrainer } from './modules/GrammarTrainer';
import { ListeningStudio } from './modules/ListeningStudio';
import { ReadingDojo } from './modules/ReadingDojo';
import { SearchAndChat } from './modules/SearchAndChat';
import { VocabTrainer } from './modules/VocabTrainer';
import type {
  AuthUser,
  CasualConversation,
  CustomItem,
  FocusTopic,
  FuriganaMode,
  GrammarQuestion,
  LangMode,
  ListeningDrill,
  PersonalMistake,
  ProgressItem,
  ReadingPassage,
  SlideCard,
  ThemeMode,
  TransitivityPair,
  TranslationOverride,
  UpsertCustomItemRequest,
  VocabItem,
} from './types';

const LESSON_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: '1-50', label: 'All L1–L50' },
  { value: '26-50', label: 'Intermediate L26–L50' },
  { value: '1-25', label: 'Beginner L1–L25' },
  { value: '36-50', label: 'Upper Int L36–L50' },
];

const FURIGANA_MODES: FuriganaMode[] = ['on', 'peek', 'off'];
const LANG_MODES: LangMode[] = ['en', 'zh'];

const NAV_TABS: { key: TabKey; labelEN: string; labelZH: string; icon: React.ReactNode }[] = [
  { key: 'home', labelEN: 'Home', labelZH: '主页', icon: <Home size={16} /> },
  { key: 'vocab', labelEN: 'Vocab', labelZH: '词汇', icon: <Zap size={16} /> },
  { key: 'grammar', labelEN: 'Grammar', labelZH: '语法', icon: <Sparkles size={16} /> },
  { key: 'reading', labelEN: 'Reading', labelZH: '阅读', icon: <BookOpen size={16} /> },
  { key: 'listening', labelEN: 'Listening', labelZH: '听力', icon: <Headphones size={16} /> },
  { key: 'casual', labelEN: 'Real Casual', labelZH: '地道口语', icon: <MessageCircle size={16} /> },
  { key: 'search', labelEN: 'Search & AI', labelZH: '搜索与AI', icon: <Search size={16} /> },
];

type TabKey = 'home' | 'vocab' | 'grammar' | 'reading' | 'listening' | 'casual' | 'search';

interface EditTranslationState {
  key: string;
  jp: string;
  en: string;
  zh: string;
}

export function App() {
  const [tab, setTab] = useState<TabKey>('home');
  const [theme, setTheme] = useState<ThemeMode>('matcha');
  const [lang, setLang] = useState<LangMode>('en');
  const [furigana, setFurigana] = useState<FuriganaMode>('on');
  const [lessonRange, setLessonRange] = useState<[number, number]>([1, 50]);

  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);

  const [loading, setLoading] = useState(true);
  const [vocab, setVocab] = useState<VocabItem[]>([]);
  const [grammar, setGrammar] = useState<GrammarQuestion[]>([]);
  const [slides, setSlides] = useState<SlideCard[]>([]);
  const [listening, setListening] = useState<ListeningDrill[]>([]);
  const [readings, setReadings] = useState<ReadingPassage[]>([]);
  const [casual, setCasual] = useState<CasualConversation[]>([]);
  const [mistakes, setMistakes] = useState<PersonalMistake[]>([]);
  const [transitivity, setTransitivity] = useState<TransitivityPair[]>([]);
  const [kanjiReadings, setKanjiReadings] = useState<Record<string, string>>({});

  const [focusTopics, setFocusTopics] = useState<FocusTopic[]>([]);
  const [progress, setProgress] = useState<ProgressItem[]>([]);
  const [customItems, setCustomItems] = useState<CustomItem[]>([]);
  const [overrides, setOverrides] = useState<Record<string, TranslationOverride>>({});
  const [showAddModal, setShowAddModal] = useState(false);
  const [showSwapFocus, setShowSwapFocus] = useState(false);
  const [editTrans, setEditTrans] = useState<EditTranslationState | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    registerAudioVolumeRemoteSync(({ volume, muted }) => {
      void api.setPrefs({
        audio_volume: String(volume),
        audio_muted: String(muted),
      });
    });
    return () => registerAudioVolumeRemoteSync(null);
  }, []);

  const hydrateUserState = useCallback(async () => {
    const [prefs, topics, prog, customs, ovs, ownerMistakes] = await Promise.all([
      api.getPrefs(),
      api.getFocusTopics(),
      api.getProgress(),
      api.getCustomItems(),
      api.getTranslations(),
      api.getMistakes(),
    ]);
    setFocusTopics(topics);
    setProgress(prog);
    setCustomItems(customs);
    setOverrides(ovs);
    setMistakes(ownerMistakes);

    if (prefs.theme === 'dark' || prefs.theme === 'matcha') setTheme(prefs.theme);
    if (prefs.lang === 'en' || prefs.lang === 'zh') setLang(prefs.lang);
    if (prefs.furigana === 'on' || prefs.furigana === 'peek' || prefs.furigana === 'off') setFurigana(prefs.furigana);
    if (prefs.lesson_min && prefs.lesson_max) {
      setLessonRange([Number(prefs.lesson_min) || 1, Number(prefs.lesson_max) || 50]);
    }
    if (prefs.audio_volume !== undefined) {
      setAudioVolumeState(Number(prefs.audio_volume), prefs.audio_muted === 'true', false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [data, auth] = await Promise.all([api.loadDatasets(), api.getAuthStatus()]);
        setVocab(data.vocab);
        setGrammar(data.grammar);
        setSlides(data.slides);
        setListening(data.listening);
        setReadings(data.readings);
        setCasual(data.casual);
        setTransitivity(data.transitivity);
        setKanjiReadings(data.kanjiReadings);

        setAuthUser(auth.user || null);

        if (auth.authenticated && auth.user) {
          await api.mergeGuestToAccountIfPresent();
        }
        await hydrateUserState();
      } finally {
        setLoading(false);
      }
    })();
  }, [hydrateUserState]);

  const handleSignedIn = async (user: AuthUser) => {
    setAuthUser(user);
    await hydrateUserState();
  };

  const handleLogout = async () => {
    await api.logout();
    setAuthUser(null);
    await hydrateUserState();
  };

  const updatePref = (patch: Record<string, string>) => {
    void api.setPrefs(patch);
  };

  const pinnedTopics = useMemo(() => focusTopics.filter((t) => t.pinned), [focusTopics]);
  const primaryFocus = pinnedTopics[0] || focusTopics[0];
  const solidCount = useMemo(() => progress.filter((p) => p.bucket === 'solid').length, [progress]);

  const filteredVocabCount = useMemo(
    () => vocab.filter((v) => inLessonRange(v, lessonRange)).length,
    [vocab, lessonRange]
  );
  const filteredGrammarCount = useMemo(
    () => grammar.filter((q) => inLessonRange(q, lessonRange)).length,
    [grammar, lessonRange]
  );
  const filteredReadingsCount = useMemo(
    () => readings.filter((r) => inLessonRange(r, lessonRange)).length,
    [readings, lessonRange]
  );
  const filteredListeningCount = useMemo(
    () => listening.filter((d) => inLessonRange(d, lessonRange)).length,
    [listening, lessonRange]
  );
  const filteredMistakes = useMemo(
    () => mistakes.filter((m) => inLessonRange(m, lessonRange)),
    [mistakes, lessonRange]
  );
  const filteredCustomItems = useMemo(
    () => customItems.filter((c) => c.lesson === 0 || inLessonRange(c, lessonRange)),
    [customItems, lessonRange]
  );

  const progressMap = useMemo(() => {
    const m: Record<string, ProgressItem> = {};
    for (const p of progress) m[p.item_id] = p;
    return m;
  }, [progress]);

  const handleRecordProgress = async (itemId: string, itemType: string, correct: boolean, starred?: boolean) => {
    try {
      const updated = await api.recordProgress(itemId, itemType, correct, starred);
      setProgress((prev) => [updated, ...prev.filter((p) => p.item_id !== updated.item_id)]);
    } catch {
      // Offline PWA fallback
    }
  };

  const handleSaveTranslation = async (targetKey: string, en: string, zh: string) => {
    const saved = await api.saveTranslation(targetKey, en, zh);
    setOverrides((prev) => ({ ...prev, [targetKey]: saved }));
  };

  const togglePinTopic = async (tag: string, pinned: boolean) => {
    const updated = await api.pinFocusTopic(tag, pinned);
    setFocusTopics(updated);
  };

  const handleSaveCustom = async (item: UpsertCustomItemRequest) => {
    const saved = await api.upsertCustomItem(item);
    setCustomItems((prev) => [saved, ...prev.filter((c) => c.id !== saved.id)]);
  };

  const handleDeleteCustom = async (id: string) => {
    await api.deleteCustomItem(id);
    setCustomItems((prev) => prev.filter((c) => c.id !== id));
  };

  const openEditModal = (key: string, jp: string, en: string, zh: string) => {
    setEditTrans({ key, jp, en, zh });
  };

  const headerTitle = authUser
    ? lang === 'zh'
      ? `${authUser.username} の日本語道場`
      : `${authUser.username}'s Nihongo Dojo`
    : 'Nihongo Dojo';

  const heroTitle = authUser ? `おかえり、${authUser.username}さん！` : 'Nihongo Dojo — 日本語道場';
  const isOwner = authUser?.role === 'owner';

  return (
    <div className={`min-h-screen furi-${furigana}`}>
      <header
        className="sticky top-0 z-30 border-b px-4 py-2.5"
        style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2.5">
          <button onClick={() => setTab('home')} className="flex items-center gap-2 font-extrabold text-lg cursor-pointer">
            <span
              className="grid h-8 w-8 place-items-center rounded-xl text-sm font-black"
              style={{ background: 'var(--primary)', color: 'var(--primary-text)' }}
            >
              日
            </span>
            <span>{headerTitle}</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Lesson Filter"
              className="rounded-full border px-2.5 py-1 text-xs font-bold"
              style={{ borderColor: 'var(--border)', background: 'var(--surface-soft)', color: 'var(--text)' }}
              value={`${lessonRange[0]}-${lessonRange[1]}`}
              onChange={(e) => {
                const [a, b] = e.target.value.split('-').map(Number);
                setLessonRange([a, b]);
                updatePref({ lesson_min: String(a), lesson_max: String(b) });
              }}
            >
              {LESSON_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <div className="inline-flex rounded-full border p-0.5" style={{ borderColor: 'var(--border)', background: 'var(--surface-soft)' }}>
              {FURIGANA_MODES.map((m) => (
                <button
                  key={m}
                  onClick={() => {
                    setFurigana(m);
                    updatePref({ furigana: m });
                  }}
                  className="rounded-full px-2.5 py-0.5 text-xs font-bold cursor-pointer"
                  style={{
                    background: furigana === m ? 'var(--primary)' : 'transparent',
                    color: furigana === m ? 'var(--primary-text)' : 'var(--muted)',
                  }}
                >
                  {m === 'on' ? 'ふりがな' : m === 'peek' ? 'Peek' : 'OFF'}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-full border p-0.5" style={{ borderColor: 'var(--border)', background: 'var(--surface-soft)' }}>
              {LANG_MODES.map((l) => (
                <button
                  key={l}
                  onClick={() => {
                    setLang(l);
                    updatePref({ lang: l });
                  }}
                  className="rounded-full px-2.5 py-0.5 text-xs font-bold cursor-pointer"
                  style={{
                    background: lang === l ? 'var(--primary)' : 'transparent',
                    color: lang === l ? 'var(--primary-text)' : 'var(--muted)',
                  }}
                >
                  {l === 'en' ? 'EN' : '简体中文'}
                </button>
              ))}
            </div>

            <button
              onClick={() => {
                const next: ThemeMode = theme === 'matcha' ? 'dark' : 'matcha';
                setTheme(next);
                updatePref({ theme: next });
              }}
              className="rounded-full border p-1.5 cursor-pointer"
              style={{ borderColor: 'var(--border)', background: 'var(--surface-soft)' }}
              title="Toggle Matcha / Dark Mode"
            >
              {theme === 'matcha' ? <Moon size={15} /> : <Sun size={15} />}
            </button>

            <button
              onClick={() => setShowAddModal(true)}
              className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold cursor-pointer"
              style={{ background: 'var(--primary)', color: 'var(--primary-text)' }}
            >
              <Plus size={14} /> {lang === 'en' ? 'Add' : '添加'}
            </button>

            {authUser ? (
              <div
                className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold"
                style={{ borderColor: 'var(--border)', background: 'var(--surface-soft)' }}
              >
                <span>
                  {isOwner ? '👑' : '👤'} {authUser.username}
                </span>
                {!isOwner && (
                  <button
                    onClick={() => setShowPasswordModal(true)}
                    className="opacity-65 hover:opacity-100 cursor-pointer"
                    title={lang === 'zh' ? '修改密码' : 'Change password'}
                  >
                    <KeyRound size={13} />
                  </button>
                )}
                <button
                  onClick={() => void handleLogout()}
                  className="opacity-65 hover:opacity-100 cursor-pointer"
                  title={lang === 'zh' ? '退出登录' : 'Sign out'}
                >
                  <LogOut size={13} />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setShowAuthModal(true)}
                className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold cursor-pointer"
                style={{ borderColor: 'var(--primary)', background: 'var(--primary-soft)', color: 'var(--primary)' }}
              >
                <LogIn size={13} />
                <span>{lang === 'zh' ? '访客 · 登录' : 'Guest · Sign In'}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-5 pb-16">
        <nav className="mb-5 flex gap-2 overflow-x-auto pb-1">
          {NAV_TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-4 py-2 text-sm font-bold transition cursor-pointer"
              style={{
                background: tab === t.key ? 'var(--primary)' : 'var(--surface)',
                color: tab === t.key ? 'var(--primary-text)' : 'var(--muted)',
                borderColor: tab === t.key ? 'var(--primary)' : 'var(--border)',
              }}
            >
              {t.icon} {lang === 'en' ? t.labelEN : t.labelZH}
            </button>
          ))}
        </nav>

        {loading ? (
          <div className="dojo-card p-10 text-center font-semibold opacity-70">
            {lang === 'en' ? 'Loading your L1–L50 Nihongo Dojo...' : '正在加载你的 L1–L50 日语道场...'}
          </div>
        ) : tab === 'home' ? (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-5">
              <div className="dojo-card p-5 md:col-span-3">
                <span
                  className="mb-2 inline-block rounded-full px-3 py-0.5 text-xs font-bold"
                  style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}
                >
                  🌱{' '}
                  {lang === 'en'
                    ? `${authUser ? 'Synced Profile' : 'Guest Mode (Local Browser)'} · L${lessonRange[0]}–L${lessonRange[1]} Active`
                    : `${authUser ? '账号已同步' : '访客模式（保存在本地浏览器）'} · 当前范围 L${lessonRange[0]}–L${lessonRange[1]}`}
                </span>
                <h1 className="m-0 text-2xl font-extrabold">{heroTitle}</h1>
                <p className="mt-1.5 text-sm" style={{ color: 'var(--muted)' }}>
                  {lang === 'en'
                    ? `Zero overdue piles, zero streak guilt. ${solidCount} items marked solid so far · ${Object.keys(overrides).length} custom translation tweaks saved.`
                    : `没有逾期打卡压力，随时开始随时停。目前已稳固掌握 ${solidCount} 项 · 已保存 ${Object.keys(overrides).length} 条自定义翻译。`}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    onClick={() => setTab('vocab')}
                    className="rounded-xl px-4 py-2 text-sm font-bold cursor-pointer"
                    style={{ background: 'var(--primary)', color: 'var(--primary-text)' }}
                  >
                    ⚡ {lang === 'en' ? 'Start Vocab Drill' : '开始词汇练习'}
                  </button>
                  <button
                    onClick={() => setTab('casual')}
                    className="rounded-xl border px-4 py-2 text-sm font-bold cursor-pointer"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    🎧 {lang === 'en' ? 'Casual Japanese Hub' : '地道口语对话'}
                  </button>
                  <button
                    onClick={() => setTab('search')}
                    className="rounded-xl border px-4 py-2 text-sm font-bold cursor-pointer"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    🔎 {lang === 'en' ? 'Search Slides' : '搜索课堂幻灯片'}
                  </button>
                </div>
              </div>

              <div
                className="dojo-card p-5 md:col-span-2"
                style={{
                  borderColor: 'var(--accent)',
                  background: 'linear-gradient(135deg, var(--accent-soft), var(--surface))',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold text-white"
                    style={{ background: 'var(--accent)' }}
                  >
                    <Pin size={12} /> {lang === 'en' ? 'Pinned Focus' : '当前重点攻克'}
                  </span>
                  <button
                    onClick={() => setShowSwapFocus((v) => !v)}
                    className="rounded-lg border px-2.5 py-1 text-xs font-bold cursor-pointer"
                    style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
                  >
                    ⇄ {lang === 'en' ? 'Swap' : '切换'}
                  </button>
                </div>

                {primaryFocus && (
                  <>
                    <h2 className="mt-3 mb-1 text-lg font-extrabold">
                      {lang === 'en' ? primaryFocus.label_en : primaryFocus.label_zh}
                    </h2>
                    <p className="m-0 text-xs" style={{ color: 'var(--muted)' }}>
                      {lang === 'en' ? primaryFocus.description_en : primaryFocus.description_zh}
                    </p>
                  </>
                )}

                {showSwapFocus ? (
                  <div className="mt-3 space-y-1.5">
                    {focusTopics.map((ft) => (
                      <button
                        key={ft.tag}
                        onClick={() => void togglePinTopic(ft.tag, !ft.pinned)}
                        className="flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-xs font-bold cursor-pointer"
                        style={{
                          borderColor: ft.pinned ? 'var(--accent)' : 'var(--border)',
                          background: ft.pinned ? 'var(--surface)' : 'transparent',
                        }}
                      >
                        <span>{lang === 'en' ? ft.label_en : ft.label_zh}</span>
                        <span>{ft.pinned ? '📌 Pinned' : '+ Pin'}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <button
                    onClick={() => setTab('grammar')}
                    className="mt-4 w-full rounded-xl py-2 text-sm font-bold text-white cursor-pointer"
                    style={{ background: 'var(--accent)' }}
                  >
                    {lang === 'en' ? 'Drill Pinned Topic →' : '立即专项训练 →'}
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  key: 'vocab' as TabKey,
                  icon: 'あ',
                  title: lang === 'en' ? 'Vocabulary' : '词汇训练',
                  count: `${filteredVocabCount} words`,
                  desc: lang === 'en' ? 'MC meaning + Romaji/Kanji typing' : '选择题 + 罗马音/汉字拼写',
                },
                {
                  key: 'grammar' as TabKey,
                  icon: 'は',
                  title: lang === 'en' ? 'Particles & Grammar' : '助词与语法',
                  count: `${filteredGrammarCount} drills · ${transitivity.length} pairs`,
                  desc: lang === 'en' ? 'Homework, 問題 & handouts' : '手写作业、教材问题与讲义',
                },
                {
                  key: 'casual' as TabKey,
                  icon: '💬',
                  title: lang === 'en' ? 'Real Casual Hub' : '地道日常口语',
                  count: `${casual.length} dialogues`,
                  desc: lang === 'en' ? 'Izakaya, Hotel, MY/SG vs Japan' : '居酒屋、酒店、马新 vs 日本',
                },
                {
                  key: 'listening' as TabKey,
                  icon: '🎧',
                  title: lang === 'en' ? 'Reading & Listening' : '阅读与听力',
                  count: `${filteredReadingsCount} stories · ${filteredListeningCount} CD`,
                  desc: lang === 'en' ? 'Graded readings + CD 聴解' : '分级短文 + 课本CD听力',
                },
              ].map((card) => (
                <button
                  key={card.key}
                  onClick={() => setTab(card.key)}
                  className="dojo-card flex flex-col justify-between gap-2 p-4 text-left transition hover:-translate-y-0.5 cursor-pointer"
                >
                  <div>
                    <div
                      className="mb-2 grid h-10 w-10 place-items-center rounded-xl text-base font-black"
                      style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}
                    >
                      {card.icon}
                    </div>
                    <h3 className="m-0 text-base font-extrabold">{card.title}</h3>
                    <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>
                      {card.desc}
                    </p>
                  </div>
                  <span
                    className="inline-block w-fit rounded-full px-2.5 py-0.5 text-xs font-bold"
                    style={{ background: 'var(--surface-soft)', color: 'var(--muted)' }}
                  >
                    {card.count}
                  </span>
                </button>
              ))}
            </div>

            <KanaChartCard lang={lang} />

            <div className={`grid grid-cols-1 gap-4 ${isOwner ? 'md:grid-cols-2' : ''}`}>
              <div className="dojo-card p-4">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="m-0 text-sm font-extrabold">
                    📝{' '}
                    {lang === 'en'
                      ? `My Custom Words & Notes (${filteredCustomItems.length})`
                      : `我的自定义词汇与笔记 (${filteredCustomItems.length})`}
                  </h3>
                  <button
                    onClick={() => setShowAddModal(true)}
                    className="text-xs font-bold cursor-pointer"
                    style={{ color: 'var(--primary)' }}
                  >
                    + Add
                  </button>
                </div>
                {filteredCustomItems.length === 0 ? (
                  <p className="text-xs" style={{ color: 'var(--muted)' }}>
                    {lang === 'en'
                      ? authUser
                        ? 'Click "+ Add" anytime to jot down a new word or grammar note — synced to your account!'
                        : 'Click "+ Add" anytime to jot down a word or note in this browser — sign in anytime to sync across devices!'
                      : authUser
                        ? '随时点击右上角「+ 添加」记录课堂新词或语法笔记，自动同步至你的个人账号！'
                        : '随时点击右上角「+ 添加」在本地浏览器记录新词或笔记，登录后自动同步至个人账号！'}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {filteredCustomItems.slice(0, 5).map((c) => (
                      <div key={c.id} className="flex items-start justify-between rounded-xl p-2.5" style={{ background: 'var(--surface-soft)' }}>
                        <div>
                          <div className="font-bold text-sm">
                            <FuriganaText text={c.furigana || c.jp} />{' '}
                            <span className="text-xs font-normal opacity-70">L{c.lesson}</span>
                          </div>
                          <div className="text-xs" style={{ color: 'var(--muted)' }}>
                            {lang === 'en' ? c.en || c.zh : c.zh || c.en}
                          </div>
                        </div>
                        <button onClick={() => void handleDeleteCustom(c.id)} className="opacity-50 hover:opacity-100 cursor-pointer">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {isOwner && (
                <div className="dojo-card p-4">
                  <h3 className="m-0 mb-2 text-sm font-extrabold">
                    ⭐{' '}
                    {lang === 'en'
                      ? `Class Traps & Mistakes (${filteredMistakes.length} from homework)`
                      : `课堂易错本（来自手写作业 ${filteredMistakes.length} 条）`}
                  </h3>
                  <div className="space-y-2">
                    {filteredMistakes.slice(0, 3).map((m) => (
                      <div key={m.id} className="rounded-xl p-2.5 text-xs" style={{ background: 'var(--surface-soft)' }}>
                        <div className="font-bold">
                          L{m.lesson} · {m.correct_answer}
                        </div>
                        <div className="mt-0.5" style={{ color: 'var(--muted)' }}>
                          {lang === 'en' ? m.explanation_en : m.explanation_zh}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : tab === 'vocab' ? (
          <VocabTrainer
            vocab={vocab}
            lessonRange={lessonRange}
            lang={lang}
            progressMap={progressMap}
            overrides={overrides}
            onRecord={(id, ok, star) => handleRecordProgress(id, 'vocab', ok, star)}
            onEditTranslation={openEditModal}
          />
        ) : tab === 'grammar' ? (
          <GrammarTrainer
            questions={grammar}
            slides={slides}
            transitivityPairs={transitivity}
            focusTopics={focusTopics}
            lessonRange={lessonRange}
            lang={lang}
            progressMap={progressMap}
            overrides={overrides}
            onRecord={(id, ok, star) => handleRecordProgress(id, 'grammar', ok, star)}
            onEditTranslation={openEditModal}
          />
        ) : tab === 'reading' ? (
          <ReadingDojo
            readings={readings}
            lessonRange={lessonRange}
            lang={lang}
            overrides={overrides}
            onRecord={(id, ok) => handleRecordProgress(id, 'reading', ok)}
            onEditTranslation={openEditModal}
          />
        ) : tab === 'listening' ? (
          <ListeningStudio
            drills={listening}
            lessonRange={lessonRange}
            lang={lang}
            progressMap={progressMap}
            overrides={overrides}
            onRecord={(id, ok) => handleRecordProgress(id, 'listening', ok)}
            onEditTranslation={openEditModal}
          />
        ) : tab === 'casual' ? (
          <CasualHub
            conversations={casual}
            lang={lang}
            overrides={overrides}
            onEditTranslation={openEditModal}
            userName={authUser?.username}
          />
        ) : (
          <SearchAndChat
            vocab={vocab}
            slides={slides}
            customItems={customItems}
            kanjiReadings={kanjiReadings}
            lessonRange={lessonRange}
            lang={lang}
            overrides={overrides}
            onEditTranslation={openEditModal}
          />
        )}
      </main>

      {showAuthModal && (
        <AuthModal
          lang={lang}
          onClose={() => setShowAuthModal(false)}
          onSignedIn={handleSignedIn}
        />
      )}
      {showPasswordModal && authUser && !isOwner && (
        <ChangePasswordModal
          lang={lang}
          username={authUser.username}
          onClose={() => setShowPasswordModal(false)}
        />
      )}
      {showAddModal && <QuickAddModal onClose={() => setShowAddModal(false)} onSave={handleSaveCustom} />}
      {editTrans && (
        <EditTranslationModal
          targetKey={editTrans.key}
          jpPreview={editTrans.jp}
          initialEN={editTrans.en}
          initialZH={editTrans.zh}
          onClose={() => setEditTrans(null)}
          onSave={handleSaveTranslation}
        />
      )}
    </div>
  );
}
export default App;
