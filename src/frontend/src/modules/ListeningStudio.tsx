import React, { useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, Pencil, Shuffle } from 'lucide-react';
import { FuriganaText } from '../components/FuriganaText';
import { AudioSpeedSelect, SyncedAudioPlayer } from '../components/SharedControls';
import {
  getMcOptionStyle,
  inLessonRange,
  pickNextWeighted,
  resolveTranslation,
} from '../lib/studyUtils';
import type { LangMode, ListeningDrill, ProgressItem, TranslationOverride } from '../types';

interface Props {
  drills: ListeningDrill[];
  lessonRange: [number, number];
  lang: LangMode;
  progressMap: Record<string, ProgressItem>;
  overrides: Record<string, TranslationOverride>;
  onRecord: (id: string, correct: boolean) => Promise<void>;
  onEditTranslation: (key: string, jp: string, en: string, zh: string) => void;
}

export const ListeningStudio: React.FC<Props> = ({
  drills,
  lessonRange,
  lang,
  progressMap,
  overrides,
  onRecord,
  onEditTranslation,
}) => {
  const [blindMode, setBlindMode] = useState(true);
  const [revealed, setRevealed] = useState(false);
  const [speed, setSpeed] = useState(1.0);
  const [current, setCurrent] = useState<ListeningDrill | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  const pool = useMemo(
    () => drills.filter((d) => inLessonRange(d, lessonRange)),
    [drills, lessonRange]
  );

  const nextDrill = (prevId?: string) => {
    const picked = pickNextWeighted(pool.length > 0 ? pool : drills, progressMap, prevId);
    setCurrent(picked);
    setSelectedIdx(null);
    setRevealed(false);
  };

  useEffect(() => {
    nextDrill();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonRange[0], lessonRange[1]]);

  if (!current) return null;

  const showTranscript = !blindMode || revealed || selectedIdx !== null;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="rounded-full px-3 py-1 text-xs font-bold" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
          🎧 Lesson {current.lesson} · {current.track_label} ({pool.length} tracks)
        </span>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setBlindMode((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold cursor-pointer"
            style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
          >
            {blindMode ? <EyeOff size={13} /> : <Eye size={13} />}
            {blindMode ? (lang === 'en' ? 'Blind-First: ON' : '盲听模式：开') : lang === 'en' ? 'Blind-First: OFF' : '盲听模式：关'}
          </button>
          <AudioSpeedSelect value={speed} onChange={setSpeed} roundedClass="rounded-full" />
        </div>
      </div>

      <div className="dojo-card p-6">
        {current.audio_path && (
          <SyncedAudioPlayer key={current.id} src={`/data/${current.audio_path}`} speed={speed} className="w-full" />
        )}

        <div className="mt-4">
          {!showTranscript ? (
            <button
              onClick={() => setRevealed(true)}
              className="w-full rounded-xl border border-dashed py-6 text-center text-sm font-bold opacity-75 hover:opacity-100 cursor-pointer"
              style={{ borderColor: 'var(--border)', background: 'var(--surface-soft)' }}
            >
              🙈 {lang === 'en' ? 'Transcript hidden (Blind-First) — listen first, or click to reveal' : '盲听模式：先听音频，或点击展开原文与译文'}
            </button>
          ) : (
            <div className="space-y-2.5">
              {current.turns.map((t, ti) => {
                const ovKey = `listening:${current.id}:t${ti + 1}`;
                const trans = resolveTranslation(overrides, ovKey, lang, t.en, t.zh);
                return (
                  <div key={ti} className="rounded-xl p-3" style={{ background: 'var(--surface-soft)' }}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full px-2 py-0.5 text-xs font-extrabold" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
                        {t.speaker}
                      </span>
                      <button
                        onClick={() =>
                          onEditTranslation(
                            ovKey,
                            t.jp,
                            overrides[ovKey]?.en || t.en,
                            overrides[ovKey]?.zh || t.zh
                          )
                        }
                        className="opacity-55 hover:opacity-100 cursor-pointer"
                        title="Edit Translation"
                      >
                        <Pencil size={13} />
                      </button>
                    </div>
                    <div className="mt-1 text-base font-bold leading-relaxed">
                      <FuriganaText text={t.furigana} />
                    </div>
                    <div className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>
                      {trans}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="mt-5 border-t pt-4" style={{ borderColor: 'var(--border)' }}>
          {current.statement_furigana ? (
            <div className="mb-3">
              <div className="text-xs font-bold uppercase opacity-70">★ Statement ({current.question_jp})</div>
              <div className="mt-1 text-base font-extrabold">
                <FuriganaText text={current.statement_furigana} />
              </div>
              {showTranscript && (
                <div className="text-xs" style={{ color: 'var(--muted)' }}>
                  {lang === 'zh' ? current.statement_zh : current.statement_en}
                </div>
              )}
            </div>
          ) : (
            <div className="mb-3 text-sm font-extrabold">{current.question_jp}</div>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {current.options.map((opt, idx) => {
              const style = getMcOptionStyle(selectedIdx !== null, idx === current.correct_index, idx === selectedIdx);
              return (
                <button
                  key={idx}
                  onClick={() => {
                    if (selectedIdx !== null) return;
                    setSelectedIdx(idx);
                    void onRecord(current.id, idx === current.correct_index);
                  }}
                  className="rounded-xl border-2 px-4 py-3 text-left text-sm font-bold cursor-pointer"
                  style={style}
                >
                  <FuriganaText text={opt} />
                </button>
              );
            })}
          </div>

          {selectedIdx !== null && (
            <div className="mt-4 rounded-xl p-4" style={{ background: 'var(--primary-soft)' }}>
              <div className="text-sm font-semibold">
                {selectedIdx === current.correct_index ? '✨ 正解！ ' : '💡 '}
                {lang === 'zh' ? current.explanation_zh : current.explanation_en}
              </div>
              <div className="mt-3 flex justify-end">
                <button
                  onClick={() => nextDrill(current.id)}
                  className="rounded-xl px-4 py-2 text-sm font-bold cursor-pointer"
                  style={{ background: 'var(--primary)', color: 'var(--primary-text)' }}
                >
                  {lang === 'en' ? 'Next Listening Drill →' : '下一道听力题 →'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="flex justify-center">
        <button
          onClick={() => nextDrill(current.id)}
          className="inline-flex items-center gap-1.5 text-xs font-bold opacity-65 hover:opacity-100 cursor-pointer"
        >
          <Shuffle size={13} /> {lang === 'en' ? 'Pick another random track' : '随机换一道听力'}
        </button>
      </div>
    </div>
  );
};
