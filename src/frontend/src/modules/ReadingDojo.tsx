import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Pencil, Volume2 } from 'lucide-react';
import { FuriganaText } from '../components/FuriganaText';
import { AudioSpeedSelect, SyncedAudioPlayer } from '../components/SharedControls';
import {
  getMcOptionStyle,
  inLessonRange,
  playDataAudio,
  resolveTranslation,
} from '../lib/studyUtils';
import type { LangMode, ReadingPassage, TranslationOverride } from '../types';

interface Props {
  readings: ReadingPassage[];
  lessonRange: [number, number];
  lang: LangMode;
  overrides: Record<string, TranslationOverride>;
  onRecord: (id: string, correct: boolean) => Promise<void>;
  onEditTranslation: (key: string, jp: string, en: string, zh: string) => void;
}

export const ReadingDojo: React.FC<Props> = ({
  readings,
  lessonRange,
  lang,
  overrides,
  onRecord,
  onEditTranslation,
}) => {
  const [active, setActive] = useState<ReadingPassage | null>(null);
  const [showTrans, setShowTrans] = useState(false);
  const [speed, setSpeed] = useState(1.0);
  const [answers, setAnswers] = useState<Record<number, number>>({});

  const filteredReadings = useMemo(
    () => readings.filter((r) => inLessonRange(r, lessonRange)),
    [readings, lessonRange]
  );

  useEffect(() => {
    if (active && !inLessonRange(active, lessonRange)) {
      setActive(null);
    }
  }, [active, lessonRange]);

  if (!active) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="m-0 text-lg font-extrabold">
            📖{' '}
            {lang === 'en'
              ? `Graded Reading Dojo (${filteredReadings.length} Stories · L${lessonRange[0]}–L${lessonRange[1]})`
              : `分级阅读道场（L${lessonRange[0]}–L${lessonRange[1]} 共 ${filteredReadings.length} 篇）`}
          </h2>
        </div>
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {filteredReadings.map((r) => (
            <button
              key={r.id}
              onClick={() => {
                setActive(r);
                setAnswers({});
                setShowTrans(false);
              }}
              className="dojo-card flex flex-col justify-between gap-2 p-4 text-left transition hover:-translate-y-0.5 cursor-pointer"
            >
              <div>
                <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full px-2.5 py-0.5 text-xs font-bold" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
                    L{r.lesson_min}–L{r.lesson_max}
                  </span>
                  {r.grammar_focus.slice(0, 2).map((g) => (
                    <span key={g} className="rounded-full px-2 py-0.5 text-xs font-semibold" style={{ background: 'var(--surface-soft)', color: 'var(--muted)' }}>
                      {g}
                    </span>
                  ))}
                </div>
                <div className="text-base font-extrabold">
                  <FuriganaText text={r.title_jp} />
                </div>
                <div className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>
                  {lang === 'zh' ? r.title_zh : r.title_en}
                </div>
              </div>
              <div className="text-xs font-bold opacity-65">
                {r.sentences.length} {lang === 'en' ? 'sentences · Audio + 3 Qs' : '句 · 附朗读音频与3道理解题'}
              </div>
            </button>
          ))}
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
        <ArrowLeft size={16} /> {lang === 'en' ? 'All Readings' : '返回阅读列表'}
      </button>

      <div className="dojo-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="rounded-full px-2.5 py-0.5 text-xs font-bold" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
              L{active.lesson_min}–L{active.lesson_max} · {active.grammar_focus.join(' / ')}
            </span>
            <h2 className="mt-2 mb-0.5 text-xl font-extrabold">
              <FuriganaText text={active.title_jp} />
            </h2>
            <div className="text-sm" style={{ color: 'var(--muted)' }}>
              {lang === 'zh' ? active.title_zh : active.title_en}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowTrans((v) => !v)}
              className="rounded-lg border px-3 py-1.5 text-xs font-bold cursor-pointer"
              style={{ borderColor: 'var(--border)' }}
            >
              {showTrans ? (lang === 'en' ? 'Hide Translations' : '隐藏译文') : lang === 'en' ? 'Show Translations' : '显示译文'}
            </button>
            <AudioSpeedSelect value={speed} onChange={setSpeed} />
          </div>
        </div>

        {active.audio_path && (
          <SyncedAudioPlayer src={`/data/${active.audio_path}`} speed={speed} className="mt-4 w-full" />
        )}

        <div className="mt-5 space-y-3">
          {active.sentences.map((s, idx) => {
            const ovKey = `reading:${active.id}:s${idx + 1}`;
            const trans = resolveTranslation(overrides, ovKey, lang, s.en, s.zh);
            return (
              <div key={idx} className="rounded-xl p-3.5" style={{ background: 'var(--surface-soft)' }}>
                <div className="flex items-start justify-between gap-2">
                  <div className="text-base font-semibold leading-loose">
                    <FuriganaText text={s.furigana} />
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {s.audio_path && (
                      <button
                        onClick={() => playDataAudio(s.audio_path, speed)}
                        className="rounded-lg border p-1.5 cursor-pointer"
                        style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
                        title="Play this sentence"
                      >
                        <Volume2 size={14} />
                      </button>
                    )}
                    <button
                      onClick={() =>
                        onEditTranslation(
                          ovKey,
                          s.jp,
                          overrides[ovKey]?.en || s.en,
                          overrides[ovKey]?.zh || s.zh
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
                {showTrans && (
                  <div className="mt-1.5 text-xs" style={{ color: 'var(--muted)' }}>
                    {trans}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-5">
          <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>
            {lang === 'en' ? 'Key Vocabulary' : '重点词汇'}
          </h3>
          <div className="flex flex-wrap gap-2">
            {active.key_vocab.map((kv, i) => (
              <div key={i} className="rounded-xl border px-3 py-1.5 text-xs" style={{ borderColor: 'var(--border)' }}>
                <span className="font-bold">
                  <FuriganaText text={kv.furigana} />
                </span>{' '}
                <span style={{ color: 'var(--muted)' }}>— {lang === 'zh' ? kv.zh : kv.en}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="dojo-card p-5">
        <h3 className="m-0 mb-3 text-base font-extrabold">
          ✅ {lang === 'en' ? 'Comprehension Check' : '阅读理解测验'}
        </h3>
        <div className="space-y-4">
          {active.questions.map((q, qi) => {
            const chosen = answers[qi];
            return (
              <div key={qi} className="rounded-xl border p-4" style={{ borderColor: 'var(--border)' }}>
                <div className="font-bold leading-relaxed">
                  Q{qi + 1}. <FuriganaText text={q.question_jp} />
                </div>
                {showTrans && (
                  <div className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>
                    {lang === 'zh' ? q.question_zh : q.question_en}
                  </div>
                )}
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {q.options.map((opt, oi) => {
                    const style = getMcOptionStyle(chosen !== undefined, oi === q.correct_index, oi === chosen);
                    return (
                      <button
                        key={oi}
                        onClick={() => {
                          if (chosen !== undefined) return;
                          setAnswers((prev) => ({ ...prev, [qi]: oi }));
                          void onRecord(`${active.id}-q${qi}`, oi === q.correct_index);
                        }}
                        className="rounded-lg border-2 px-3 py-2 text-left text-sm font-semibold cursor-pointer"
                        style={style}
                      >
                        <FuriganaText text={opt} />
                      </button>
                    );
                  })}
                </div>
                {chosen !== undefined && (
                  <div className="mt-2.5 rounded-lg p-2.5 text-xs" style={{ background: 'var(--primary-soft)' }}>
                    {lang === 'zh' ? q.explanation_zh : q.explanation_en}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
