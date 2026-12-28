import React, { useMemo, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Pencil, Repeat } from 'lucide-react';
import { FuriganaText } from '../components/FuriganaText';
import { AudioSpeedSelect, SyncedAudioPlayer } from '../components/SharedControls';
import { formatSpeakerLabel, playDataAudio, resolveTranslation } from '../lib/studyUtils';
import type { CasualConversation, LangMode, TranslationOverride } from '../types';

const CAT_LABELS: Record<string, { en: string; zh: string; emoji: string }> = {
  all: { en: 'All 36 Scenarios', zh: '全部 36 个场景', emoji: '✨' },
  travel_survival: { en: 'Customer & Travel', zh: '餐厅酒店与旅行', emoji: '🍜' },
  casual_social: { en: 'Casual Friends (タメ口)', zh: '本地朋友闲聊', emoji: '🍻' },
  my_sg_vs_japan: { en: 'MY / SG vs. Japan', zh: '马新 vs 日本文化', emoji: '🇲🇾' },
  everyday_topics: { en: 'Topics & Hobbies', zh: '日常话题与兴趣', emoji: '💬' },
  politeness_switching: { en: 'Politeness Switch', zh: '敬语切换平语', emoji: '🔄' },
};

interface Props {
  conversations: CasualConversation[];
  lang: LangMode;
  overrides: Record<string, TranslationOverride>;
  onEditTranslation: (key: string, jp: string, en: string, zh: string) => void;
  userName?: string;
}

export const CasualHub: React.FC<Props> = ({
  conversations,
  lang,
  overrides,
  onEditTranslation,
  userName,
}) => {
  const [cat, setCat] = useState<string>('all');
  const [active, setActive] = useState<CasualConversation | null>(null);
  const [blind, setBlind] = useState(false);
  const [showTextbook, setShowTextbook] = useState(true);
  const [speed, setSpeed] = useState(1.0);

  const filtered = useMemo(
    () => (cat === 'all' ? conversations : conversations.filter((c) => c.category === cat)),
    [conversations, cat]
  );

  if (!active) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(CAT_LABELS).map(([k, info]) => (
            <button
              key={k}
              onClick={() => setCat(k)}
              className="rounded-full border px-3 py-1.5 text-xs font-bold cursor-pointer"
              style={{
                background: cat === k ? 'var(--primary)' : 'var(--surface)',
                color: cat === k ? 'var(--primary-text)' : 'var(--muted)',
                borderColor: cat === k ? 'var(--primary)' : 'var(--border)',
              }}
            >
              {info.emoji} {lang === 'zh' ? info.zh : info.en}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {filtered.map((c) => {
            const info = CAT_LABELS[c.category] || CAT_LABELS.everyday_topics;
            return (
              <button
                key={c.id}
                onClick={() => {
                  setActive(c);
                  setBlind(false);
                }}
                className="dojo-card flex flex-col justify-between gap-2 p-4 text-left transition hover:-translate-y-0.5 cursor-pointer"
              >
                <div>
                  <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full px-2.5 py-0.5 text-xs font-bold" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
                      {info.emoji} {lang === 'zh' ? info.zh : info.en}
                    </span>
                    <span className="rounded-full px-2 py-0.5 text-xs font-semibold" style={{ background: 'var(--surface-soft)', color: 'var(--muted)' }}>
                      {c.difficulty} · {c.voice_engine || 'neural'}
                    </span>
                  </div>
                  <div className="text-base font-extrabold">
                    <FuriganaText text={c.title_jp} />
                  </div>
                  <div className="mt-0.5 text-xs font-semibold" style={{ color: 'var(--muted)' }}>
                    {lang === 'zh' ? c.title_zh : c.title_en}
                  </div>
                </div>
                <div className="text-xs opacity-70">{lang === 'zh' ? c.scenario_zh : c.scenario_en}</div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <button
        onClick={() => setActive(null)}
        className="inline-flex items-center gap-1.5 text-sm font-bold cursor-pointer"
        style={{ color: 'var(--primary)' }}
      >
        <ArrowLeft size={16} /> {lang === 'en' ? 'All 36 Real-Life Scenarios' : '返回全部 36 个真实场景'}
      </button>

      <div className="dojo-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="rounded-full px-2.5 py-0.5 text-xs font-bold" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
              {active.difficulty} · {active.voice_engine || 'Multi-Speaker'}
            </span>
            <h2 className="mt-2 mb-0.5 text-xl font-extrabold">
              <FuriganaText text={active.title_jp} />
            </h2>
            <div className="text-sm font-semibold" style={{ color: 'var(--muted)' }}>
              {lang === 'zh' ? active.title_zh : active.title_en}
            </div>
            <p className="mt-1.5 text-xs" style={{ color: 'var(--muted)' }}>
              🎭 {lang === 'zh' ? active.register_note_zh : active.register_note_en}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setBlind((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer"
              style={{ borderColor: 'var(--border)' }}
            >
              {blind ? <EyeOff size={13} /> : <Eye size={13} />} {lang === 'en' ? 'Blur JP' : '模糊盲听'}
            </button>
            <button
              onClick={() => setShowTextbook((v) => !v)}
              className="rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer"
              style={{
                borderColor: showTextbook ? 'var(--primary)' : 'var(--border)',
                color: showTextbook ? 'var(--primary)' : 'var(--muted)',
              }}
            >
              📘 {lang === 'en' ? 'Textbook vs Street' : '课本 vs 地道口语'}
            </button>
            <AudioSpeedSelect value={speed} onChange={setSpeed} />
          </div>
        </div>

        {active.audio_path && (
          <SyncedAudioPlayer src={`/data/${active.audio_path}`} speed={speed} className="mt-4 w-full" />
        )}
      </div>

      <div className="dojo-card space-y-3 p-5">
        {active.turns.map((t, idx) => {
          const ovKey = `casual:${active.id}:t${idx + 1}`;
          const trans = resolveTranslation(overrides, ovKey, lang, t.en, t.zh);
          return (
            <div key={idx} className="rounded-xl border p-3.5" style={{ borderColor: 'var(--border)', background: 'var(--surface-soft)' }}>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="rounded-full px-2.5 py-0.5 text-xs font-extrabold" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
                  {formatSpeakerLabel(t.speaker, userName)}
                </span>
                <div className="flex items-center gap-1.5">
                  {t.audio_path && (
                    <button
                      onClick={() => playDataAudio(t.audio_path, speed)}
                      className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-bold cursor-pointer"
                      style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
                    >
                      <Repeat size={12} /> {lang === 'en' ? 'Replay' : '重听'}
                    </button>
                  )}
                  <button
                    onClick={() =>
                      onEditTranslation(
                        ovKey,
                        t.jp,
                        overrides[ovKey]?.en || t.en,
                        overrides[ovKey]?.zh || t.zh
                      )
                    }
                    className="rounded-lg border p-1 opacity-65 hover:opacity-100 cursor-pointer"
                    style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
                    title="Edit Translation"
                  >
                    <Pencil size={12} />
                  </button>
                </div>
              </div>

              <div className={`text-base font-bold leading-loose transition ${blind ? 'blur-sm hover:blur-none cursor-pointer' : ''}`}>
                <FuriganaText text={t.furigana} />
              </div>
              <div className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
                {trans}
              </div>

              {showTextbook && (
                <div
                  className="mt-2.5 rounded-lg border border-dashed px-3 py-2 text-xs"
                  style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
                >
                  <div>
                    <strong>📘 {lang === 'en' ? 'Textbook equivalent:' : '课本说法：'}</strong> {t.textbook_equivalent_jp}
                  </div>
                  <div className="mt-0.5" style={{ color: 'var(--muted)' }}>
                    <strong>💡 {lang === 'en' ? 'Street nuance:' : '地道解析：'}</strong>{' '}
                    {lang === 'zh' ? t.casual_nuance_zh : t.casual_nuance_en}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="dojo-card p-5">
        <h3 className="m-0 mb-3 text-sm font-extrabold">
          🔥 {lang === 'en' ? 'Steal These Real-Life Phrases' : '必背地道表达'}
        </h3>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {active.key_phrases.map((kp, i) => (
            <div key={i} className="rounded-xl border p-3 text-xs" style={{ borderColor: 'var(--border)' }}>
              <div className="text-sm font-extrabold">
                <FuriganaText text={kp.furigana} />
              </div>
              <div className="mt-0.5 font-semibold" style={{ color: 'var(--primary)' }}>
                {lang === 'zh' ? kp.zh : kp.en}
              </div>
              <div className="mt-1" style={{ color: 'var(--muted)' }}>
                {lang === 'zh' ? kp.usage_tip_zh : kp.usage_tip_en}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
