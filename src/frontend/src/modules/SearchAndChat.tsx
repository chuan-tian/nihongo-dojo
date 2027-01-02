import React, { useMemo, useState } from 'react';
import { Bot, KeyRound, Pencil, Search, Send, Volume2 } from 'lucide-react';
import { FuriganaText } from '../components/FuriganaText';
import { ModalShell } from '../components/SharedControls';
import { api, getVisitorGeminiKey, setVisitorGeminiKey } from '../lib/api';
import { createUnifiedSearchEngine } from '../lib/jpSearch';
import { inLessonRange, playDataAudio, resolveTranslation } from '../lib/studyUtils';
import type {
  CustomItem,
  LangMode,
  SlideCard,
  SlideIndexItem,
  TranslationOverride,
  VocabIndexItem,
  VocabItem,
} from '../types';

const QUICK_CHIPS = ['ように', 'ために', '自動詞', '尊敬語', '謙譲語', 'と・ば・たら', 'んです', 'て形'] as const;

interface Props {
  vocab: VocabItem[];
  slides: SlideCard[];
  customItems: CustomItem[];
  kanjiReadings: Record<string, string>;
  lessonRange: [number, number];
  lang: LangMode;
  overrides: Record<string, TranslationOverride>;
  onEditTranslation: (key: string, jp: string, en: string, zh: string) => void;
}

interface ChatMessage {
  role: 'user' | 'bot';
  text: string;
  foundInSyllabus?: boolean;
  lessons?: number[];
  source?: string;
  slides?: SlideIndexItem[];
  vocab?: VocabIndexItem[];
}

export const SearchAndChat: React.FC<Props> = ({
  vocab,
  slides,
  customItems,
  kanjiReadings,
  lessonRange,
  lang,
  overrides,
  onEditTranslation,
}) => {
  const [query, setQuery] = useState('');
  const [restrictToRange, setRestrictToRange] = useState(false);
  const [lightboxSlide, setLightboxSlide] = useState<SlideIndexItem | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [showKeyBox, setShowKeyBox] = useState(false);
  const [visitorKey, setVisitorKey] = useState(() => getVisitorGeminiKey());
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'bot',
      text:
        lang === 'zh'
          ? '你好！问我任何日语语法、助词或词汇问题（例如：“ように 和 ために 有什么区别？”、“jidoushi vs tadoushi” 或 “ざるを得ない 学过吗？”）。我会先检索你的 L1–L50 课堂幻灯片与词汇，已学过就直接展示对应课程和幻灯片！'
          : 'Hi! Ask me any Japanese grammar, particle, or vocabulary question in Japanese or Romaji (e.g. "What is the difference between ように and ために?", "jidoushi vs tadoushi", or "Have I learnt ざるを得ない?"). I always check your L1–L50 class slides & vocab first!',
    },
  ]);

  const isFilteredRange = lessonRange[0] !== 1 || lessonRange[1] !== 50;

  const scopedVocab = useMemo(
    () => (restrictToRange && isFilteredRange ? vocab.filter((v) => inLessonRange(v, lessonRange)) : vocab),
    [vocab, restrictToRange, isFilteredRange, lessonRange]
  );

  const scopedSlides = useMemo(
    () => (restrictToRange && isFilteredRange ? slides.filter((s) => inLessonRange(s, lessonRange)) : slides),
    [slides, restrictToRange, isFilteredRange, lessonRange]
  );

  const searchEngine = useMemo(
    () => createUnifiedSearchEngine(scopedVocab, scopedSlides, kanjiReadings),
    [scopedVocab, scopedSlides, kanjiReadings]
  );

  const trimmed = query.trim();

  const matchedSlides = useMemo(
    () => (trimmed ? searchEngine.searchSlides(trimmed, 12) : []),
    [searchEngine, trimmed]
  );

  const matchedVocab = useMemo(
    () => (trimmed ? searchEngine.searchVocab(trimmed, 20) : []),
    [searchEngine, trimmed]
  );

  const matchedCustom = useMemo(() => {
    if (!trimmed) return [];
    const qNorm = searchEngine.normalize(trimmed);
    return customItems.filter((c) => {
      if (restrictToRange && isFilteredRange && c.lesson > 0 && !inLessonRange(c, lessonRange)) {
        return false;
      }
      if (qNorm.isPureJapaneseReading) {
        const cNorm = searchEngine.normalize(`${c.jp} ${c.romaji}`);
        if (cNorm.hira.includes(qNorm.hira)) return true;
      }
      return `${c.jp} ${c.furigana} ${c.romaji} ${c.en} ${c.zh} ${c.notes}`
        .toLowerCase()
        .includes(qNorm.lower);
    });
  }, [customItems, trimmed, searchEngine, restrictToRange, isFilteredRange, lessonRange]);

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = chatInput.trim();
    if (!q || chatBusy) return;
    setChatInput('');
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    setChatBusy(true);
    try {
      const res = await api.chat(q, lang);
      setMessages((prev) => [
        ...prev,
        {
          role: 'bot',
          text: res.answer,
          foundInSyllabus: res.found_in_syllabus,
          lessons: res.lessons,
          source: res.source,
          slides: res.matched_slides,
          vocab: res.matched_vocab,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          role: 'bot',
          text:
            lang === 'zh'
              ? '离线状态下无法连接后端 AI Sensei，请使用左侧本地即时搜索！'
              : 'Offline right now — use the instant local search on the left!',
        },
      ]);
    } finally {
      setChatBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      <div className="space-y-4 lg:col-span-7">
        <div className="dojo-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-extrabold">
              <Search size={18} style={{ color: 'var(--primary)' }} />
              <span>{lang === 'en' ? 'Instant Vocab & Class Slide Search' : '词汇与课堂幻灯片即时搜索'}</span>
            </div>

            {isFilteredRange && (
              <div
                className="inline-flex rounded-full border p-0.5 text-xs font-bold"
                style={{ borderColor: 'var(--border)', background: 'var(--surface-soft)' }}
              >
                <button
                  type="button"
                  onClick={() => setRestrictToRange(false)}
                  className="rounded-full px-2.5 py-0.5 cursor-pointer"
                  style={{
                    background: !restrictToRange ? 'var(--primary)' : 'transparent',
                    color: !restrictToRange ? 'var(--primary-text)' : 'var(--muted)',
                  }}
                >
                  {lang === 'en' ? 'All L1–L50' : '全部 L1–L50'}
                </button>
                <button
                  type="button"
                  onClick={() => setRestrictToRange(true)}
                  className="rounded-full px-2.5 py-0.5 cursor-pointer"
                  style={{
                    background: restrictToRange ? 'var(--primary)' : 'transparent',
                    color: restrictToRange ? 'var(--primary-text)' : 'var(--muted)',
                  }}
                >
                  L{lessonRange[0]}–L{lessonRange[1]}
                </button>
              </div>
            )}
          </div>

          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              lang === 'en'
                ? 'Type Japanese or Romaji (ように / youni, 自動詞 / jidoushi, maniaimasu, 赶得上)...'
                : '支持日语或罗马音同结果检索（ように / youni、自動詞 / jidoushi、maniaimasu、赶得上）...'
            }
            className="mt-3 w-full rounded-xl border-2 px-4 py-2.5 text-base font-semibold"
            style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
          />
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {QUICK_CHIPS.map((chip) => (
              <button
                key={chip}
                onClick={() => setQuery(chip)}
                className="rounded-full border px-2.5 py-0.5 text-xs font-bold cursor-pointer"
                style={{ borderColor: 'var(--border)', background: 'var(--surface-soft)', color: 'var(--muted)' }}
              >
                {chip}
              </button>
            ))}
          </div>
        </div>

        {trimmed && (
          <>
            <div className="dojo-card p-5">
              <h3 className="m-0 mb-3 text-sm font-extrabold">
                🖼️{' '}
                {lang === 'en'
                  ? `Matching Class Slides & Handouts (${matchedSlides.length})`
                  : `匹配的课堂幻灯片与讲义 (${matchedSlides.length})`}
              </h3>
              {matchedSlides.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--muted)' }}>
                  {lang === 'en' ? 'No slides matched this keyword.' : '没有匹配该关键词的课堂幻灯片。'}
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {matchedSlides.map((sl) => (
                    <div
                      key={sl.id}
                      onClick={() => setLightboxSlide(sl)}
                      className="cursor-pointer rounded-xl border p-3 transition hover:border-emerald-600"
                      style={{ borderColor: 'var(--border)', background: 'var(--surface-soft)' }}
                    >
                      <div className="mb-1 flex items-center justify-between text-xs font-bold">
                        <span style={{ color: 'var(--primary)' }}>
                          {sl.lesson ? `Lesson ${sl.lesson}` : `Handout (L${sl.lesson_min ?? 1}–L${sl.lesson_max ?? 50})`} · #
                          {sl.page_or_slide}
                        </span>
                        <span className="opacity-60">🔍 Zoom</span>
                      </div>
                      <div className="text-xs font-extrabold">{sl.title}</div>
                      <img
                        src={`/data/${sl.image_path}`}
                        alt={sl.title}
                        loading="lazy"
                        className="mt-2 w-full rounded-lg border"
                        style={{ borderColor: 'var(--border)' }}
                      />
                      <p className="mt-2 mb-0 text-xs" style={{ color: 'var(--muted)' }}>
                        {lang === 'zh' ? sl.summary_zh : sl.summary_en}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="dojo-card p-5">
              <h3 className="m-0 mb-3 text-sm font-extrabold">
                📚{' '}
                {lang === 'en'
                  ? `Matching Vocabulary (${matchedVocab.length + matchedCustom.length})`
                  : `匹配的已学词汇 (${matchedVocab.length + matchedCustom.length})`}
              </h3>
              {matchedVocab.length === 0 && matchedCustom.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--muted)' }}>
                  {lang === 'en'
                    ? 'No vocabulary matched — try asking AI Sensei on the right!'
                    : '未在已学词汇中找到——试试在右侧问 AI Sensei！'}
                </p>
              ) : (
                <div className="space-y-2">
                  {matchedCustom.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-xl border p-3"
                      style={{ borderColor: 'var(--accent)', background: 'var(--accent-soft)' }}
                    >
                      <div className="text-xs font-bold" style={{ color: 'var(--accent)' }}>
                        Custom Note · {c.lesson > 0 ? `L${c.lesson}` : 'All'}
                      </div>
                      <div className="font-extrabold">
                        <FuriganaText text={c.furigana || c.jp} />
                      </div>
                      <div className="text-xs">{lang === 'zh' ? c.zh || c.en : c.en || c.zh}</div>
                    </div>
                  ))}

                  {matchedVocab.map((v) => {
                    const ovKey = `vocab:${v.id}`;
                    const meaning = resolveTranslation(overrides, ovKey, lang, v.meaning_en, v.meaning_zh);
                    return (
                      <div
                        key={v.id}
                        className="flex items-start justify-between gap-2 rounded-xl p-3"
                        style={{ background: 'var(--surface-soft)' }}
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-base font-extrabold">
                              <FuriganaText text={v.furigana} />
                            </span>
                            <span className="text-xs opacity-65">({v.romaji})</span>
                            <span
                              className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                              style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}
                            >
                              {v.lesson > 0 ? `L${v.lesson}` : `Ref L${v.lesson_min ?? 1}–L${v.lesson_max ?? 50}`} · {v.pos}
                            </span>
                            {v.transitivity && (
                              <span
                                className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                                style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                              >
                                {v.transitivity.kind === 'intransitive' ? '自動詞(が)' : '他動詞(を)'}
                                {v.transitivity.pair_word ? ` ⇄ ${v.transitivity.pair_word}` : ''}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-sm font-semibold" style={{ color: 'var(--muted)' }}>
                            {meaning}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {v.audio_path && (
                            <button
                              onClick={() => playDataAudio(v.audio_path)}
                              className="rounded-lg border p-1.5 cursor-pointer"
                              style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
                              title="Play pronunciation"
                            >
                              <Volume2 size={14} />
                            </button>
                          )}
                          <button
                            onClick={() =>
                              onEditTranslation(
                                ovKey,
                                v.kanji || v.kana,
                                overrides[ovKey]?.en || v.meaning_en,
                                overrides[ovKey]?.zh || v.meaning_zh
                              )
                            }
                            className="rounded-lg border p-1.5 opacity-65 hover:opacity-100 cursor-pointer"
                            style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
                            title="Edit Translation"
                          >
                            <Pencil size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <div className="lg:col-span-5">
        <div className="dojo-card flex h-[640px] flex-col p-4">
          <div className="mb-3 flex items-center justify-between border-b pb-2.5" style={{ borderColor: 'var(--border)' }}>
            <div className="flex items-center gap-2 font-extrabold">
              <Bot size={18} style={{ color: 'var(--primary)' }} />
              <span>AI Sensei</span>
            </div>
            <button
              type="button"
              onClick={() => setShowKeyBox((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold cursor-pointer"
              style={{
                borderColor: visitorKey ? 'var(--primary)' : 'var(--border)',
                background: visitorKey ? 'var(--primary-soft)' : 'var(--surface-soft)',
                color: visitorKey ? 'var(--primary)' : 'var(--muted)',
              }}
              title={
                lang === 'zh'
                  ? '填入你自己的免费 Gemini API Key（仅保存在本地浏览器中）'
                  : 'Enter your own free Gemini API Key (saved only in your browser)'
              }
            >
              <KeyRound size={12} />
              <span>
                {visitorKey
                  ? lang === 'zh'
                    ? '已配置个人 Key'
                    : 'My Gemini Key ✓'
                  : lang === 'zh'
                    ? '配置 Gemini Key'
                    : 'Gemini Key'}
              </span>
            </button>
          </div>

          {showKeyBox && (
            <div
              className="mb-3 rounded-xl border p-2.5 text-xs"
              style={{ borderColor: 'var(--border)', background: 'var(--surface-soft)' }}
            >
              <div className="mb-1.5 font-bold">
                🔑{' '}
                {lang === 'zh'
                  ? '使用你自己的免费 Google AI Studio API Key（仅保存在当前浏览器 localStorage）'
                  : 'Bring Your Own Free Gemini API Key (stored strictly in this browser)'}
              </div>
              <div className="flex gap-1.5">
                <input
                  type="password"
                  value={visitorKey}
                  onChange={(e) => {
                    setVisitorKey(e.target.value);
                    setVisitorGeminiKey(e.target.value);
                  }}
                  placeholder="AIzaSy..."
                  className="flex-1 rounded-lg border px-2.5 py-1 text-xs"
                  style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
                />
                {visitorKey && (
                  <button
                    type="button"
                    onClick={() => {
                      setVisitorKey('');
                      setVisitorGeminiKey('');
                    }}
                    className="rounded-lg border px-2 py-1 text-xs font-bold cursor-pointer"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    {lang === 'zh' ? '清除' : 'Clear'}
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="flex-1 space-y-3 overflow-y-auto pr-1">
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`rounded-2xl p-3 text-sm ${m.role === 'user' ? 'ml-10' : 'mr-4 border'}`}
                style={
                  m.role === 'user'
                    ? { background: 'var(--primary)', color: 'var(--primary-text)' }
                    : { background: 'var(--surface-soft)', borderColor: 'var(--border)' }
                }
              >
                {m.role === 'bot' && m.foundInSyllabus !== undefined && (
                  <div className="mb-1.5">
                    {m.foundInSyllabus ? (
                      <span
                        className="inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                        style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}
                      >
                        ✅ {lang === 'zh' ? '课堂已学资料' : 'Found in Syllabus'}
                        {m.lessons && m.lessons.length > 0 ? `: L${m.lessons.join(', L')}` : ''}
                      </span>
                    ) : (
                      <span
                        className="inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
                        style={{ background: 'var(--accent)' }}
                      >
                        ✨ {lang === 'zh' ? 'L1–L50 尚未学过' : 'Not in L1–L50 Yet'}
                      </span>
                    )}
                  </div>
                )}

                <div className="whitespace-pre-wrap leading-relaxed">{m.text}</div>

                {m.slides && m.slides.length > 0 && (
                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    {m.slides.slice(0, 2).map((sl) => (
                      <button
                        key={sl.id}
                        onClick={() => setLightboxSlide(sl)}
                        className="rounded-lg border p-1.5 text-left cursor-pointer"
                        style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
                      >
                        <div className="truncate text-[11px] font-bold" style={{ color: 'var(--primary)' }}>
                          L{sl.lesson ?? 'Ref'} · #{sl.page_or_slide}
                        </div>
                        <img src={`/data/${sl.image_path}`} alt={sl.title} className="mt-1 w-full rounded" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {chatBusy && (
              <div className="rounded-2xl p-3 text-xs opacity-65" style={{ background: 'var(--surface-soft)' }}>
                {lang === 'zh' ? '正在检索 L1–L50 资料并思考回答...' : 'Searching your L1–L50 syllabus...'}
              </div>
            )}
          </div>

          <form onSubmit={handleSendChat} className="mt-3 flex gap-2 border-t pt-2.5" style={{ borderColor: 'var(--border)' }}>
            <input
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={lang === 'zh' ? '问助词、语法、词汇怎么用...' : 'Ask about grammar, particles, or vocab...'}
              className="flex-1 rounded-xl border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
            />
            <button
              type="submit"
              disabled={chatBusy}
              className="inline-flex items-center gap-1 rounded-xl px-3.5 py-2 text-sm font-bold cursor-pointer"
              style={{ background: 'var(--primary)', color: 'var(--primary-text)' }}
            >
              <Send size={15} />
            </button>
          </form>
        </div>
      </div>

      {lightboxSlide && (
        <ModalShell title={lightboxSlide.title} onClose={() => setLightboxSlide(null)} maxWidthClass="max-w-4xl">
          <img
            src={`/data/${lightboxSlide.image_path}`}
            alt={lightboxSlide.title}
            className="w-full rounded-xl border"
            style={{ borderColor: 'var(--border)' }}
          />
          <p className="mt-3 mb-0 text-sm" style={{ color: 'var(--muted)' }}>
            {lang === 'zh' ? lightboxSlide.summary_zh : lightboxSlide.summary_en}
          </p>
        </ModalShell>
      )}
    </div>
  );
};
