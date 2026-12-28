import React, { useState } from 'react';
import { Save } from 'lucide-react';
import { ModalShell } from './SharedControls';

interface Props {
  targetKey: string;
  jpPreview: string;
  initialEN: string;
  initialZH: string;
  onClose: () => void;
  onSave: (targetKey: string, en: string, zh: string) => Promise<void>;
}

export const EditTranslationModal: React.FC<Props> = ({
  targetKey,
  jpPreview,
  initialEN,
  initialZH,
  onClose,
  onSave,
}) => {
  const [en, setEn] = useState(initialEN);
  const [zh, setZh] = useState(initialZH);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(targetKey, en.trim(), zh.trim());
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title="✏️ Edit Direct Translation" onClose={onClose}>
      <div className="mb-3 rounded-lg px-3 py-2 text-sm font-semibold" style={{ background: 'var(--surface-soft)' }}>
        {jpPreview}
      </div>
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <div>
          <label className="mb-1 block text-xs font-bold uppercase opacity-75">English (Direct from JP)</label>
          <input
            className="w-full rounded-lg border px-3 py-2 text-sm"
            style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
            value={en}
            onChange={(e) => setEn(e.target.value)}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold uppercase opacity-75">简体中文 (Direct from JP)</label>
          <input
            className="w-full rounded-lg border px-3 py-2 text-sm"
            style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
            value={zh}
            onChange={(e) => setZh(e.target.value)}
          />
        </div>
        <div className="mt-1 flex justify-end gap-2">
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
            <Save size={15} /> {saving ? 'Saving...' : 'Save to DB'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
};
