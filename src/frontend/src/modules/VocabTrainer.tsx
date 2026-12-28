import React, { useEffect, useMemo, useState } from 'react';
import { Pencil, RotateCcw, Star, Volume2 } from 'lucide-react';
import { FuriganaText } from '../components/FuriganaText';
import { matchesVocabWrittenAnswer } from '../lib/jpSearch';
import {
  getMcOptionStyle,
  inLessonRange,
  pickNextWeighted,
  playDataAudio,
  resolveTranslation,
  shuffle,
} from '../lib/studyUtils';
import type { LangMode, ProgressItem, TranslationOverride, VocabItem } from '../types';

type VocabMode = 'mc_meaning' | 'mc_reverse' | 'write_jp';
type FocusFilter = 'all' | 'shaky' | 'starred';

interface Props {
  vocab: VocabItem[];
  lessonRange: [number, number];
  lang: LangMode;
  progressMap: Record<string, ProgressItem>;
  overrides: Record<string, TranslationOverride>;
  onRecord: (id: string, correct: boolean, starred?: boolean) => Promise<void>;
  onEditTranslation: (key: string, jp: string, en: string, zh: string) => void;
}

export const VocabTrainer: React.FC<Props> = ({
  vocab,
  lessonRange,
  lang,
  progressMap,
  overrides,
  onRecord,
  onEditTranslation,
}) => {
  const [mode, setMode] = useState<VocabMode>('mc_meaning');
  const [onlyFocus, setOnlyFocus] = useState<FocusFilter>('all');
  const [current, setCurrent] = useState<VocabItem | null>(null);
  const [options, setOptions] = useState<VocabItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [writeState, setWriteState] = useState<'idle' | 'correct' | 'wrong'>('idle');
  const [sessionStats, setSessionStats] = useState({ right: 0, total: 0 });

  const rangeVocab = useMemo(
    () => vocab.filter((v) => inLessonRange(v, lessonRange)),
    [vocab, lessonRange]
  );

  const pool = useMemo(() => {
    return rangeVocab.filter((v) => {
      const p = progressMap[v.id];
      if (onlyFocus === 'shaky') return p?.bucket === 'shaky' || p?.bucket === 'learning';
      if (onlyFocus === 'starred') return Boolean(p?.starred);
      return true;
    });
  }, [rangeVocab, onlyFocus, progressMap]);

  const getMeaning = (v: VocabItem) =>
    resolveTranslation(overrides, `vocab:${v.id}`, lang, v.meaning_en, v.meaning_zh);

  const nextCard = (prevId?: string) => {
    const activePool = pool.length > 0 ? pool : rangeVocab;
    const picked = pickNextWeighted(activePool, progressMap, prevId);
    setCurrent(picked);
    setSelectedId(null);
    setTyped('');
    setWriteState('idle');
    if (picked) {
      const distractorSource = rangeVocab.length >= 4 ? rangeVocab : vocab;
      const distractors = shuffle(
        distractorSource.filter(
          (x) => x.id !== picked.id && x.meaning_en !== picked.meaning_en && x.kana !== picked.kana
        )
      ).slice(0, 3);
      setOptions(shuffle([picked, ...distractors]));
    }
  };

  useEffect(() => {
    nextCard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonRange[0], lessonRange[1], onlyFocus, mode]);

  if (!current) {
    return (
      <div className="dojo-card p-8 text-center">
        <p className="text-sm opacity-75">
          {lang === 'en' ? 'No vocabulary items match this filter yet.' : '当前筛选条件下暂无词汇。'}
        </p>
      </div>
    );
  }

  const prog = progressMap[current.id];
  const isStarred = Boolean(prog?.starred);
  const ovKey = `vocab:${current.id}`;
  const curEN = overrides[ovKey]?.en || current.meaning_en;
  const curZH = overrides[ovKey]?.zh || current.meaning_zh;

  const handlePickOption = async (opt: VocabItem) => {
    if (selectedId) return;
    setSelectedId(opt.id);
    const ok = opt.id === current.id;
    setSessionStats((s) => ({ right: s.right + (ok ? 1 : 0), total: s.total + 1 }));
    playDataAudio(current.audio_path);
    await onRecord(current.id, ok);
  };

  const handleCheckWrite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!typed.trim() || writeState !== 'idle') return;
    const ok = matchesVocabWrittenAnswer(typed, current);
    setWriteState(ok ? 'correct' : 'wrong');
    setSessionStats((s) => ({ right: s.right + (ok ? 1 : 0), total: s.total + 1 }));
    playDataAudio(current.audio_path);
    await onRecord(current.id, ok);
  };

  const handleOverrideCorrect = async () => {
    setWriteState('correct');
    await onRecord(current.id, true);
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-full border p-0.5" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
          {(
            [
              ['mc_meaning', lang === 'en' ? 'JP → Meaning (MC)' : '日 → 释义（选择）'],
              ['mc_reverse', lang === 'en' ? 'Meaning → JP (MC)' : '释义 → 日（选择）'],
              ['write_jp', lang === 'en' ? 'Write Romaji/Kana/Kanji' : '拼写（罗马音/假名/汉字）'],
            ] as [VocabMode, string][]
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setMode(k)}
              className="rounded-full px-3 py-1 text-xs font-bold cursor-pointer"
              style={{
                background: mode === k ? 'var(--primary)' : 'transparent',
                color: mode === k ? 'var(--primary-text)' : 'var(--muted)',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <select
            className="rounded-full border px-2.5 py-1 text-xs font-bold"
            style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
            value={onlyFocus}
            onChange={(e) => setOnlyFocus(e.target.value as FocusFilter)}
          >
            <option value="all">{lang === 'en' ? `All (${pool.length})` : `全部 (${pool.length})`}</option>
            <option value="shaky">{lang === 'en' ? 'Shaky / Learning' : '生疏词汇'}</option>
            <option value="starred">{lang === 'en' ? '⭐ Starred' : '⭐ 收藏'}</option>
          </select>
          <span className="rounded-full px-2.5 py-1 text-xs font-bold" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
            {sessionStats.right}/{sessionStats.total}
          </span>
        </div>
      </div>

      <div className="dojo-card p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full px-2.5 py-0.5 text-xs font-bold" style={{ background: 'var(--surface-soft)', color: 'var(--muted)' }}>
              {current.lesson > 0
                ? `Lesson ${current.lesson}`
                : `Ref L${current.lesson_min ?? 1}–L${current.lesson_max ?? 50}`}{' '}
              · {current.pos}
            </span>
            {current.transitivity && (
              <span className="rounded-full px-2.5 py-0.5 text-xs font-bold" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
                {current.transitivity.kind === 'intransitive' ? '自動詞 (が)' : '他動詞 (を)'}
                {current.transitivity.pair_word ? ` ⇄ ${current.transitivity.pair_word}` : ''}
              </span>
            )}
            {prog?.bucket && prog.bucket !== 'new' && (
              <span className="rounded-full px-2 py-0.5 text-xs font-bold" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
                {prog.bucket}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => playDataAudio(current.audio_path)}
              className="rounded-lg border p-2 hover:opacity-80 cursor-pointer"
              style={{ borderColor: 'var(--border)' }}
              title="Play Audio"
            >
              <Volume2 size={16} />
            </button>
            <button
              onClick={() => void onRecord(current.id, true, !isStarred)}
              className="rounded-lg border p-2 cursor-pointer"
              style={{ borderColor: isStarred ? 'var(--gold)' : 'var(--border)', color: isStarred ? 'var(--gold)' : 'var(--muted)' }}
              title="Star word"
            >
              <Star size={16} fill={isStarred ? 'currentColor' : 'none'} />
            </button>
            <button
              onClick={() => onEditTranslation(ovKey, current.kanji || current.kana, curEN, curZH)}
              className="rounded-lg border p-2 cursor-pointer"
              style={{ borderColor: 'var(--border)', color: 'var(--muted)' }}
              title="Edit Translation"
            >
              <Pencil size={15} />
            </button>
          </div>
        </div>

        <div className="my-6 text-center">
          {mode === 'mc_meaning' ? (
            <>
              <div className="text-3xl font-extrabold leading-relaxed">
                <FuriganaText text={current.furigana} />
              </div>
              {current.particle_hint && (
                <div className="mt-1 text-sm font-semibold" style={{ color: 'var(--muted)' }}>
                  {current.particle_hint}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>
                {mode === 'write_jp'
                  ? lang === 'en'
                    ? 'Type in Romaji, Kana, or Kanji'
                    : '请输入罗马音、假名或汉字'
                  : lang === 'en'
                    ? 'Select the matching Japanese word'
                    : '选择对应的日语词汇'}
              </div>
              <div className="mt-2 text-2xl font-extrabold" style={{ color: 'var(--primary)' }}>
                {getMeaning(current)}
              </div>
              {current.particle_hint && (
                <div className="mt-1 text-xs font-semibold" style={{ color: 'var(--muted)' }}>
                  Hint: {current.particle_hint}
                </div>
              )}
            </>
          )}
        </div>

        {mode !== 'write_jp' ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {options.map((opt) => {
              const style = getMcOptionStyle(selectedId !== null, opt.id === current.id, selectedId === opt.id);
              return (
                <button
                  key={opt.id}
                  onClick={() => void handlePickOption(opt)}
                  className="rounded-xl border-2 px-4 py-3.5 text-left text-base font-bold transition cursor-pointer"
                  style={style}
                >
                  {mode === 'mc_meaning' ? getMeaning(opt) : <FuriganaText text={opt.furigana} />}
                </button>
              );
            })}
          </div>
        ) : (
          <form onSubmit={handleCheckWrite} className="space-y-3">
            <input
              autoFocus
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              disabled={writeState !== 'idle'}
              placeholder={lang === 'en' ? 'e.g. maniaimasu / まにあいます / 間に合います' : '例如：maniaimasu / まにあいます / 間に合います'}
              className="w-full rounded-xl border-2 px-4 py-3 text-lg font-semibold"
              style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
            />
            {writeState === 'idle' && (
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="flex-1 rounded-xl py-2.5 text-sm font-bold cursor-pointer"
                  style={{ background: 'var(--primary)', color: 'var(--primary-text)' }}
                >
                  {lang === 'en' ? 'Check Answer' : '检查答案'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWriteState('wrong');
                    playDataAudio(current.audio_path);
                    void onRecord(current.id, false);
                  }}
                  className="rounded-xl border px-4 py-2.5 text-sm font-bold cursor-pointer"
                  style={{ borderColor: 'var(--border)' }}
                >
                  {lang === 'en' ? 'Reveal' : '查看答案'}
                </button>
              </div>
            )}
          </form>
        )}

        {(selectedId || writeState !== 'idle') && (
          <div className="mt-4 rounded-xl p-4" style={{ background: 'var(--primary-soft)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-lg font-extrabold">
                  <FuriganaText text={current.furigana} />{' '}
                  <span className="text-sm font-semibold opacity-75">({current.romaji})</span>
                </div>
                <div className="text-sm font-semibold" style={{ color: 'var(--muted)' }}>
                  {getMeaning(current)}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {writeState === 'wrong' && (
                  <button
                    onClick={() => void handleOverrideCorrect()}
                    className="rounded-lg border px-3 py-1.5 text-xs font-bold cursor-pointer"
                    style={{ borderColor: 'var(--primary)', color: 'var(--primary)', background: 'var(--surface)' }}
                  >
                    {lang === 'en' ? 'I knew this ✓' : '我其实会 ✓'}
                  </button>
                )}
                <button
                  onClick={() => nextCard(current.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-bold cursor-pointer"
                  style={{ background: 'var(--primary)', color: 'var(--primary-text)' }}
                >
                  {lang === 'en' ? 'Next Word →' : '下一个词 →'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="flex justify-center">
        <button
          onClick={() => nextCard(current.id)}
          className="inline-flex items-center gap-1.5 text-xs font-bold opacity-65 hover:opacity-100 cursor-pointer"
        >
          <RotateCcw size={13} /> {lang === 'en' ? 'Skip to another word (no penalty)' : '换一题（无扣分）'}
        </button>
      </div>
    </div>
  );
};
