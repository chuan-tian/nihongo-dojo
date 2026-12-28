import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import type { UpsertCustomItemRequest } from '../types';
import { ModalShell } from './SharedControls';

const CUSTOM_KINDS = ['vocab', 'note'] as const;

interface Props {
  onClose: () => void;
  onSave: (item: UpsertCustomItemRequest) => Promise<void>;
}

export const QuickAddModal: React.FC<Props> = ({ onClose, onSave }) => {
  const [kind, setKind] = useState<'vocab' | 'note'>('vocab');
  const [lesson, setLesson] = useState(50);
  const [jp, setJp] = useState('');
  const [furigana, setFurigana] = useState('');
  const [romaji, setRomaji] = useState('');
  const [en, setEn] = useState('');
  const [zh, setZh] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jp.trim()) return;
    setSaving(true);
    try {
      await onSave({
        kind,
        lesson,
        jp: jp.trim(),
        furigana: furigana.trim() || jp.trim(),
        romaji: romaji.trim(),
        en: en.trim(),
        zh: zh.trim(),
        notes: notes.trim(),
        tags: ['custom'],
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title="＋ Add Custom Word or Grammar Note" onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <div className="flex gap-2">
          {CUSTOM_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className="flex-1 rounded-lg border py-1.5 text-sm font-bold cursor-pointer"
              style={{
                borderColor: kind === k ? 'var(--primary)' : 'var(--border)',
                background: kind === k ? 'var(--primary-soft)' : 'transparent',
                color: kind === k ? 'var(--primary)' : 'var(--muted)',
              }}
            >
              {k === 'vocab' ? 'Vocabulary Word' : 'Grammar / Class Note'}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-2">
            <label className="mb-1 block text-xs font-bold opacity-75">Japanese (Kanji/Kana) *</label>
            <input
              required
              placeholder="例: 間に合います / ～ざるを得ない"
              className="w-full rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
              value={jp}
              onChange={(e) => setJp(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold opacity-75">Lesson #</label>
            <input
              type="number"
              min={0}
              max={100}
              className="w-full rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
              value={lesson}
              onChange={(e) => setLesson(Number(e.target.value))}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block text-xs font-bold opacity-75">Furigana (optional)</label>
            <input
              placeholder="間[ま]に合[あ]います"
              className="w-full rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
              value={furigana}
              onChange={(e) => setFurigana(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold opacity-75">Romaji (optional)</label>
            <input
              placeholder="maniaimasu"
              className="w-full rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
              value={romaji}
              onChange={(e) => setRomaji(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block text-xs font-bold opacity-75">English Meaning</label>
            <input
              placeholder="be in time"
              className="w-full rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
              value={en}
              onChange={(e) => setEn(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold opacity-75">简体中文意思</label>
            <input
              placeholder="赶得上、来得及"
              className="w-full rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
              value={zh}
              onChange={(e) => setZh(e.target.value)}
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold opacity-75">Extra Notes / Example</label>
          <textarea
            rows={2}
            placeholder="Any usage tip from class..."
            className="w-full rounded-lg border px-3 py-2 text-sm"
            style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border px-3 py-1.5 text-sm font-semibold cursor-pointer"
            style={{ borderColor: 'var(--border)' }}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-sm font-bold cursor-pointer"
            style={{ background: 'var(--primary)', color: 'var(--primary-text)' }}
          >
            <Plus size={15} /> {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
};
