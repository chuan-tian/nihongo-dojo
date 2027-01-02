import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { LangMode } from '../types';

const VOWEL_COLS = ['a', 'i', 'u', 'e', 'o'] as const;

const SCRIPT_MODES: { key: KanaScriptMode; labelEN: string; labelZH: string }[] = [
  { key: 'both', labelEN: 'あ + ア Both', labelZH: 'あ + ア 对照' },
  { key: 'hiragana', labelEN: 'あ Hiragana', labelZH: 'あ 平假名' },
  { key: 'katakana', labelEN: 'ア Katakana', labelZH: 'ア 片假名' },
];

const GOJUON_ROWS: KanaRow[] = [
  {
    rowLabel: 'a',
    cells: [
      { hira: 'あ', kata: 'ア', romaji: 'a' },
      { hira: 'い', kata: 'イ', romaji: 'i' },
      { hira: 'う', kata: 'ウ', romaji: 'u' },
      { hira: 'え', kata: 'エ', romaji: 'e' },
      { hira: 'お', kata: 'オ', romaji: 'o' },
    ],
  },
  {
    rowLabel: 'k',
    cells: [
      { hira: 'か', kata: 'カ', romaji: 'ka' },
      { hira: 'き', kata: 'キ', romaji: 'ki' },
      { hira: 'く', kata: 'ク', romaji: 'ku' },
      { hira: 'け', kata: 'ケ', romaji: 'ke' },
      { hira: 'こ', kata: 'コ', romaji: 'ko' },
    ],
  },
  {
    rowLabel: 's',
    cells: [
      { hira: 'さ', kata: 'サ', romaji: 'sa' },
      { hira: 'し', kata: 'シ', romaji: 'shi' },
      { hira: 'す', kata: 'ス', romaji: 'su' },
      { hira: 'せ', kata: 'セ', romaji: 'se' },
      { hira: 'そ', kata: 'ソ', romaji: 'so' },
    ],
  },
  {
    rowLabel: 't',
    cells: [
      { hira: 'た', kata: 'タ', romaji: 'ta' },
      { hira: 'ち', kata: 'チ', romaji: 'chi' },
      { hira: 'つ', kata: 'ツ', romaji: 'tsu' },
      { hira: 'て', kata: 'テ', romaji: 'te' },
      { hira: 'と', kata: 'ト', romaji: 'to' },
    ],
  },
  {
    rowLabel: 'n',
    cells: [
      { hira: 'な', kata: 'ナ', romaji: 'na' },
      { hira: 'に', kata: 'ニ', romaji: 'ni' },
      { hira: 'ぬ', kata: 'ヌ', romaji: 'nu' },
      { hira: 'ね', kata: 'ネ', romaji: 'ne' },
      { hira: 'の', kata: 'ノ', romaji: 'no' },
    ],
  },
  {
    rowLabel: 'h',
    cells: [
      { hira: 'は', kata: 'ハ', romaji: 'ha' },
      { hira: 'ひ', kata: 'ヒ', romaji: 'hi' },
      { hira: 'ふ', kata: 'フ', romaji: 'fu' },
      { hira: 'へ', kata: 'ヘ', romaji: 'he' },
      { hira: 'ほ', kata: 'ホ', romaji: 'ho' },
    ],
  },
  {
    rowLabel: 'm',
    cells: [
      { hira: 'ま', kata: 'マ', romaji: 'ma' },
      { hira: 'み', kata: 'ミ', romaji: 'mi' },
      { hira: 'む', kata: 'ム', romaji: 'mu' },
      { hira: 'め', kata: 'メ', romaji: 'me' },
      { hira: 'も', kata: 'モ', romaji: 'mo' },
    ],
  },
  {
    rowLabel: 'y',
    cells: [
      { hira: 'や', kata: 'ヤ', romaji: 'ya' },
      null,
      { hira: 'ゆ', kata: 'ユ', romaji: 'yu' },
      null,
      { hira: 'よ', kata: 'ヨ', romaji: 'yo' },
    ],
  },
  {
    rowLabel: 'r',
    cells: [
      { hira: 'ら', kata: 'ラ', romaji: 'ra' },
      { hira: 'り', kata: 'リ', romaji: 'ri' },
      { hira: 'る', kata: 'ル', romaji: 'ru' },
      { hira: 'れ', kata: 'レ', romaji: 're' },
      { hira: 'ろ', kata: 'ロ', romaji: 'ro' },
    ],
  },
  {
    rowLabel: 'w',
    cells: [
      { hira: 'わ', kata: 'ワ', romaji: 'wa' },
      null,
      null,
      null,
      { hira: 'を', kata: 'ヲ', romaji: 'wo' },
    ],
  },
  {
    rowLabel: 'n',
    cells: [{ hira: 'ん', kata: 'ン', romaji: 'n' }, null, null, null, null],
  },
];

type KanaScriptMode = 'both' | 'hiragana' | 'katakana';

interface KanaCell {
  hira: string;
  kata: string;
  romaji: string;
}

interface KanaRow {
  rowLabel: string;
  cells: (KanaCell | null)[];
}

export interface KanaChartCardProps {
  lang: LangMode;
}

export const KanaChartCard: React.FC<KanaChartCardProps> = ({ lang }) => {
  const [mode, setMode] = useState<KanaScriptMode>('both');
  const [expanded, setExpanded] = useState(true);

  return (
    <div className="dojo-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="m-0 text-base font-extrabold">
            🔤{' '}
            {lang === 'en'
              ? 'Hiragana & Katakana Chart (五十音図 · 46 Basic Gojūon)'
              : '平假名与片假名五十音图（基础 46 音）'}
          </h3>
          <p className="m-0 mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>
            {lang === 'en'
              ? 'Quick visual reference for あ–ん and ア–ン with Hepburn romaji.'
              : 'あ–ん 与 ア–ン 基础五十音与罗马音速查表。'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {expanded && (
            <div
              className="inline-flex rounded-full border p-0.5"
              style={{ borderColor: 'var(--border)', background: 'var(--surface-soft)' }}
            >
              {SCRIPT_MODES.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setMode(m.key)}
                  className="rounded-full px-3 py-1 text-xs font-bold cursor-pointer"
                  style={{
                    background: mode === m.key ? 'var(--primary)' : 'transparent',
                    color: mode === m.key ? 'var(--primary-text)' : 'var(--muted)',
                  }}
                >
                  {lang === 'en' ? m.labelEN : m.labelZH}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold cursor-pointer"
            style={{ borderColor: 'var(--border)', background: 'var(--surface-soft)', color: 'var(--muted)' }}
          >
            {expanded ? (
              <>
                <ChevronUp size={14} /> {lang === 'en' ? 'Hide' : '收起'}
              </>
            ) : (
              <>
                <ChevronDown size={14} /> {lang === 'en' ? 'Show' : '展开'}
              </>
            )}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="mt-4 overflow-x-auto">
          <div className="min-w-[320px] space-y-1.5">
            <div className="grid grid-cols-[2rem_repeat(5,minmax(0,1fr))] items-center gap-1.5 px-1">
              <span />
              {VOWEL_COLS.map((col) => (
                <div
                  key={col}
                  className="text-center text-xs font-extrabold uppercase tracking-wider"
                  style={{ color: 'var(--muted)' }}
                >
                  {col}
                </div>
              ))}
            </div>

            {GOJUON_ROWS.map((row, rowIdx) => (
              <div
                key={`${row.rowLabel}-${rowIdx}`}
                className="grid grid-cols-[2rem_repeat(5,minmax(0,1fr))] items-stretch gap-1.5"
              >
                <div
                  className="flex items-center justify-center text-xs font-extrabold uppercase"
                  style={{ color: 'var(--muted)' }}
                >
                  {rowIdx === 0 ? '·' : row.rowLabel}
                </div>

                {row.cells.map((cell, colIdx) =>
                  cell ? (
                    <div
                      key={cell.romaji}
                      className="flex flex-col items-center justify-center rounded-xl border px-1.5 py-2 text-center"
                      style={{ borderColor: 'var(--border)', background: 'var(--surface-soft)' }}
                    >
                      {mode === 'both' ? (
                        <div className="flex items-baseline justify-center gap-1.5 leading-tight">
                          <span className="text-lg font-extrabold sm:text-xl">{cell.hira}</span>
                          <span className="text-sm font-bold opacity-75 sm:text-base" style={{ color: 'var(--primary)' }}>
                            {cell.kata}
                          </span>
                        </div>
                      ) : (
                        <div className="text-lg font-extrabold leading-tight sm:text-xl">
                          {mode === 'hiragana' ? cell.hira : cell.kata}
                        </div>
                      )}
                      <div className="mt-0.5 text-[11px] font-semibold leading-none" style={{ color: 'var(--muted)' }}>
                        {cell.romaji}
                      </div>
                    </div>
                  ) : (
                    <div
                      key={`empty-${rowIdx}-${colIdx}`}
                      className="rounded-xl border border-dashed opacity-35"
                      style={{ borderColor: 'var(--border)' }}
                    />
                  )
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
