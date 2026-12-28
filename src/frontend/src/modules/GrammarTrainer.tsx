import React, { useEffect, useMemo, useState } from 'react';
import { Eye, Pencil, Pin, RotateCcw, Star } from 'lucide-react';
import { FuriganaText } from '../components/FuriganaText';
import {
  getMcOptionStyle,
  inLessonRange,
  pickNextWeighted,
  resolveTranslation,
} from '../lib/studyUtils';
import type {
  FocusTopic,
  GrammarQuestion,
  LangMode,
  ProgressItem,
  SlideCard,
  TransitivityPair,
  TranslationOverride,
} from '../types';

interface Props {
  questions: GrammarQuestion[];
  slides: SlideCard[];
  transitivityPairs: TransitivityPair[];
  focusTopics: FocusTopic[];
  lessonRange: [number, number];
  lang: LangMode;
  progressMap: Record<string, ProgressItem>;
  overrides: Record<string, TranslationOverride>;
  onRecord: (id: string, correct: boolean, starred?: boolean) => Promise<void>;
  onEditTranslation: (key: string, jp: string, en: string, zh: string) => void;
}

function matchesFocusTag(q: GrammarQuestion, tag: string): boolean {
  const joined = `${q.tags.join(' ')} ${q.question_type} ${q.explanation_en}`.toLowerCase();
  if (tag === '自動詞 vs 他動詞') {
    return (
      q.question_type === 'transitivity' ||
      joined.includes('自動詞') ||
      joined.includes('他動詞') ||
      joined.includes('transitiv')
    );
  }
  if (tag === 'ように vs ために') return joined.includes('ように') || joined.includes('ために') || q.lesson === 36 || q.lesson === 42;
  if (tag === '尊敬語 vs 謙譲語') return q.question_type === 'keigo' || joined.includes('敬語') || q.lesson === 49 || q.lesson === 50;
  if (tag === 'と・ば・たら') return joined.includes('ば') || joined.includes('たら') || q.lesson === 35;
  if (tag === 'particles') return q.question_type === 'particle';
  if (tag === '受身・使役') return joined.includes('受身') || joined.includes('使役') || q.lesson === 37 || q.lesson === 48;
  return joined.includes(tag.toLowerCase());
}

export const GrammarTrainer: React.FC<Props> = ({
  questions,
  slides,
  transitivityPairs,
  focusTopics,
  lessonRange,
  lang,
  progressMap,
  overrides,
  onRecord,
  onEditTranslation,
}) => {
  const pinnedTags = useMemo(() => focusTopics.filter((t) => t.pinned).map((t) => t.tag), [focusTopics]);
  const [filter, setFilter] = useState<string>('all');
  const [current, setCurrent] = useState<GrammarQuestion | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [previewSlide, setPreviewSlide] = useState<SlideCard | null>(null);
  const [showPairsRef, setShowPairsRef] = useState(false);
  const [stats, setStats] = useState({ right: 0, total: 0 });

  const slideById = useMemo(() => {
    const m: Record<string, SlideCard> = {};
    for (const s of slides) m[s.id] = s;
    return m;
  }, [slides]);

  const rangeQuestions = useMemo(
    () => questions.filter((q) => inLessonRange(q, lessonRange)),
    [questions, lessonRange]
  );

  const homeworkInRangeCount = useMemo(
    () => rangeQuestions.filter((q) => q.source_type === 'homework_verified').length,
    [rangeQuestions]
  );

  const pool = useMemo(() => {
    return rangeQuestions.filter((q) => {
      if (filter === 'all') return true;
      if (filter === 'pinned') return pinnedTags.length === 0 || pinnedTags.some((t) => matchesFocusTag(q, t));
      if (filter === 'homework') return q.source_type === 'homework_verified';
      if (filter === 'particle') return q.question_type === 'particle';
      return matchesFocusTag(q, filter);
    });
  }, [rangeQuestions, filter, pinnedTags]);

  const nextQ = (prevId?: string) => {
    const picked = pickNextWeighted(pool.length > 0 ? pool : rangeQuestions, progressMap, prevId);
    setCurrent(picked);
    setSelectedIdx(null);
    setPreviewSlide(null);
  };

  useEffect(() => {
    nextQ();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, lessonRange[0], lessonRange[1]]);

  if (!current) return null;

  const prog = progressMap[current.id];
  const isStarred = Boolean(prog?.starred);
  const ovKey = `grammar:${current.id}`;
  const promptTrans = resolveTranslation(overrides, ovKey, lang, current.prompt_en, current.prompt_zh);
  const relSlides = current.related_slide_ids.map((id) => slideById[id]).filter(Boolean);

  const handleChoose = async (idx: number) => {
    if (selectedIdx !== null) return;
    setSelectedIdx(idx);
    const ok = idx === current.correct_index;
    setStats((s) => ({ right: s.right + (ok ? 1 : 0), total: s.total + 1 }));
    await onRecord(current.id, ok);
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {[
            ['all', lang === 'en' ? `All (${rangeQuestions.length})` : `全部 (${rangeQuestions.length})`],
            ['pinned', lang === 'en' ? `📌 Pinned (${pinnedTags[0] || 'Focus'})` : `📌 重点 (${pinnedTags[0] || '专项'})`],
            ['particle', lang === 'en' ? 'Particles' : '助词'],
            ['自動詞 vs 他動詞', '自動詞/他動詞'],
            ['尊敬語 vs 謙譲語', '敬語'],
            ['homework', lang === 'en' ? `My Homework (${homeworkInRangeCount})` : `我的作业 (${homeworkInRangeCount})`],
          ].map(([k, label]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className="rounded-full border px-3 py-1 text-xs font-bold cursor-pointer"
              style={{
                background: filter === k ? 'var(--primary)' : 'var(--surface)',
                color: filter === k ? 'var(--primary-text)' : 'var(--muted)',
                borderColor: filter === k ? 'var(--primary)' : 'var(--border)',
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="rounded-full px-2.5 py-1 text-xs font-bold" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>
          {stats.right}/{stats.total}
        </span>
      </div>

      {(filter === '自動詞 vs 他動詞' || (filter === 'pinned' && pinnedTags.includes('自動詞 vs 他動詞'))) && (
        <div className="dojo-card p-3.5">
          <button
            onClick={() => setShowPairsRef((v) => !v)}
            className="flex w-full items-center justify-between text-xs font-extrabold cursor-pointer"
            style={{ color: 'var(--accent)' }}
          >
            <span className="inline-flex items-center gap-1.5">
              <Pin size={13} />{' '}
              {lang === 'en'
                ? `Quick Reference: ${transitivityPairs.length} 自動詞 (が) vs 他動詞 (を) Pairs`
                : `速查表：课堂 ${transitivityPairs.length} 组自动词 (が) vs 他动词 (を)`}
            </span>
            <span>{showPairsRef ? '▲ Hide' : '▼ Show'}</span>
          </button>
          {showPairsRef && (
            <div className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {transitivityPairs.map((p, i) => (
                <div key={i} className="rounded-lg px-2.5 py-1.5 text-xs" style={{ background: 'var(--surface-soft)' }}>
                  <span className="font-bold">{p.intransitive_kanji} (が)</span> ⇄{' '}
                  <span className="font-bold">{p.transitive_kanji} (を)</span>
                  <div className="opacity-70">{lang === 'en' ? p.meaning_en : p.meaning_zh}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="dojo-card p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full px-2.5 py-0.5 text-xs font-bold" style={{ background: 'var(--surface-soft)', color: 'var(--muted)' }}>
              Lesson {current.lesson} · {current.question_type}
            </span>
            {current.source_type === 'homework_verified' && (
              <span className="rounded-full px-2.5 py-0.5 text-xs font-bold" style={{ background: 'var(--gold-soft)', color: 'var(--gold)' }}>
                ✓ Verified Homework
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => void onRecord(current.id, true, !isStarred)}
              className="rounded-lg border p-1.5 cursor-pointer"
              style={{ borderColor: isStarred ? 'var(--gold)' : 'var(--border)', color: isStarred ? 'var(--gold)' : 'var(--muted)' }}
            >
              <Star size={15} fill={isStarred ? 'currentColor' : 'none'} />
            </button>
            <button
              onClick={() =>
                onEditTranslation(
                  ovKey,
                  current.prompt_jp,
                  overrides[ovKey]?.en || current.prompt_en,
                  overrides[ovKey]?.zh || current.prompt_zh
                )
              }
              className="rounded-lg border p-1.5 cursor-pointer"
              style={{ borderColor: 'var(--border)', color: 'var(--muted)' }}
              title="Edit Translation"
            >
              <Pencil size={14} />
            </button>
          </div>
        </div>

        <div className="mt-5 mb-2 text-xl font-extrabold leading-loose">
          <FuriganaText text={current.prompt_jp} />
        </div>
        <div className="mb-5 text-sm" style={{ color: 'var(--muted)' }}>
          {promptTrans}
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {current.options.map((opt, idx) => {
            const style = getMcOptionStyle(selectedIdx !== null, idx === current.correct_index, selectedIdx === idx);
            return (
              <button
                key={idx}
                onClick={() => void handleChoose(idx)}
                className="rounded-xl border-2 px-4 py-3 text-left text-base font-bold transition cursor-pointer"
                style={style}
              >
                <FuriganaText text={opt} />
              </button>
            );
          })}
        </div>

        {selectedIdx !== null && (
          <div className="mt-4 space-y-3 rounded-xl p-4" style={{ background: 'var(--primary-soft)' }}>
            <div className="font-extrabold">
              {selectedIdx === current.correct_index ? '✨ 正解！' : '💡 '}
              <FuriganaText text={current.correct_answer} />
            </div>
            <p className="m-0 text-sm leading-relaxed">
              {lang === 'zh' ? current.explanation_zh : current.explanation_en}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap gap-1.5">
                {relSlides.slice(0, 2).map((sl) => (
                  <button
                    key={sl.id}
                    onClick={() => setPreviewSlide(previewSlide?.id === sl.id ? null : sl)}
                    className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold cursor-pointer"
                    style={{ borderColor: 'var(--primary)', background: 'var(--surface)', color: 'var(--primary)' }}
                  >
                    <Eye size={13} /> {lang === 'en' ? `View L${sl.lesson} Slide` : `查看第${sl.lesson}课幻灯片`}
                  </button>
                ))}
              </div>
              <button
                onClick={() => nextQ(current.id)}
                className="rounded-xl px-4 py-2 text-sm font-bold cursor-pointer"
                style={{ background: 'var(--primary)', color: 'var(--primary-text)' }}
              >
                {lang === 'en' ? 'Next Question →' : '下一题 →'}
              </button>
            </div>
            {previewSlide && (
              <div className="mt-2 rounded-xl border p-2" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
                <div className="mb-1 text-xs font-bold">{previewSlide.title}</div>
                <img src={`/data/${previewSlide.image_path}`} alt={previewSlide.title} className="w-full rounded-lg" />
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex justify-center">
        <button
          onClick={() => nextQ(current.id)}
          className="inline-flex items-center gap-1.5 text-xs font-bold opacity-65 hover:opacity-100 cursor-pointer"
        >
          <RotateCcw size={13} /> {lang === 'en' ? 'Skip question (no stress)' : '跳过这题（无压力）'}
        </button>
      </div>
    </div>
  );
};
