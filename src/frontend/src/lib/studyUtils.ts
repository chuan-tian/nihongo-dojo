import type { LangMode, ProgressItem, TranslationOverride } from '../types';

export const AUDIO_SPEED_OPTIONS = [0.75, 0.9, 1.0, 1.15] as const;

const AUDIO_VOLUME_STORAGE_KEY = 'nihongo_dojo_audio_volume';
const AUDIO_MUTED_STORAGE_KEY = 'nihongo_dojo_audio_muted';

const BUCKET_WEIGHTS: Record<string, number> = {
  new: 4,
  shaky: 9,
  learning: 5,
  solid: 1.5,
};

const MC_CORRECT_STYLE = {
  borderColor: '#16a34a',
  background: 'rgba(22, 163, 74, 0.14)',
};

const MC_WRONG_STYLE = {
  borderColor: '#dc2626',
  background: 'rgba(220, 38, 38, 0.12)',
};

const MC_DEFAULT_STYLE = {
  borderColor: 'var(--border)',
  background: 'var(--surface)',
};

let currentAudioVolume = readInitialVolume();
let currentAudioMuted = readInitialMuted();
const volumeListeners = new Set<(state: AudioVolumeState) => void>();
let remoteVolumeSyncCallback: ((state: AudioVolumeState) => void) | null = null;
let remoteSyncTimer: ReturnType<typeof setTimeout> | null = null;

export interface AudioVolumeState {
  volume: number;
  muted: boolean;
}

export interface LessonScopedItem {
  lesson?: number | null;
  lesson_min?: number;
  lesson_max?: number;
}

export interface McOptionStyle {
  borderColor: string;
  background: string;
}

function clampVolume(v: number): number {
  if (!Number.isFinite(v)) return 1.0;
  return Math.max(0, Math.min(1, v));
}

function readInitialVolume(): number {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(AUDIO_VOLUME_STORAGE_KEY) : null;
    if (raw !== null) return clampVolume(Number(raw));
  } catch {
    // Ignore storage errors
  }
  return 1.0;
}

function readInitialMuted(): boolean {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(AUDIO_MUTED_STORAGE_KEY) : null;
    return raw === 'true';
  } catch {
    return false;
  }
}

export function getAudioVolumeState(): AudioVolumeState {
  return { volume: currentAudioVolume, muted: currentAudioMuted };
}

export function registerAudioVolumeRemoteSync(cb: ((state: AudioVolumeState) => void) | null): void {
  remoteVolumeSyncCallback = cb;
}

export function setAudioVolumeState(volume: number, muted: boolean, persistRemote = true): void {
  const nextVol = clampVolume(volume);
  const nextMuted = Boolean(muted);
  if (Math.abs(nextVol - currentAudioVolume) < 0.001 && nextMuted === currentAudioMuted) {
    return;
  }
  currentAudioVolume = nextVol;
  currentAudioMuted = nextMuted;

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AUDIO_VOLUME_STORAGE_KEY, String(nextVol));
      localStorage.setItem(AUDIO_MUTED_STORAGE_KEY, String(nextMuted));
    }
  } catch {
    // Ignore storage errors
  }

  const snapshot: AudioVolumeState = { volume: nextVol, muted: nextMuted };
  for (const listener of volumeListeners) {
    listener(snapshot);
  }

  if (persistRemote && remoteVolumeSyncCallback) {
    if (remoteSyncTimer) clearTimeout(remoteSyncTimer);
    remoteSyncTimer = setTimeout(() => {
      remoteVolumeSyncCallback?.(snapshot);
    }, 300);
  }
}

export function subscribeAudioVolume(listener: (state: AudioVolumeState) => void): () => void {
  volumeListeners.add(listener);
  return () => {
    volumeListeners.delete(listener);
  };
}

/**
 * Interval-overlap filter across all curriculum modules.
 * Items with explicit [lesson_min, lesson_max] use their band; numbered items use [lesson, lesson].
 */
export function inLessonRange(item: LessonScopedItem, range: [number, number]): boolean {
  const hasNum = typeof item.lesson === 'number' && item.lesson > 0;
  const min = item.lesson_min ?? (hasNum ? (item.lesson as number) : 1);
  const max = item.lesson_max ?? (hasNum ? (item.lesson as number) : 50);
  return min <= range[1] && max >= range[0];
}

/** Plays any /data/* relative MP3 clip honoring persisted volume, mute, and playback speed. */
export function playDataAudio(relPath?: string | null, speed = 1.0): void {
  if (!relPath) return;
  const audio = new Audio(`/data/${relPath}`);
  audio.volume = currentAudioVolume;
  audio.muted = currentAudioMuted;
  audio.playbackRate = speed;
  void audio.play();
}

/** Resolves an English or Simplified Chinese string with user SQLite translation overrides applied. */
export function resolveTranslation(
  overrides: Record<string, TranslationOverride>,
  overrideKey: string,
  lang: LangMode,
  fallbackEN: string,
  fallbackZH: string
): string {
  const ov = overrides[overrideKey];
  return lang === 'zh' ? ov?.zh || fallbackZH : ov?.en || fallbackEN;
}

/** Returns consistent border and background colors for 4-option multiple-choice buttons. */
export function getMcOptionStyle(
  hasAnswered: boolean,
  isCorrectOption: boolean,
  isPickedOption: boolean
): McOptionStyle {
  if (!hasAnswered) return MC_DEFAULT_STYLE;
  if (isCorrectOption) return MC_CORRECT_STYLE;
  if (isPickedOption) return MC_WRONG_STYLE;
  return MC_DEFAULT_STYLE;
}

/** Formats dialogue speaker badges neutrally today and repoints dynamically when user login is added. */
export function formatSpeakerLabel(speaker: string, userName?: string): string {
  const name = userName?.trim();
  if (!name) return speaker;
  if (speaker === '客') return `客（${name}）`;
  if (speaker === '自分') return name;
  return speaker;
}

/**
 * No-Guilt Smart Queue:
 * Weights shaky items higher than learning/new/solid with gentle randomness and zero overdue debt.
 */
export function pickNextWeighted<T extends { id: string }>(
  pool: T[],
  progressMap: Record<string, ProgressItem>,
  excludeId?: string
): T | null {
  const candidates = pool.length > 1 && excludeId ? pool.filter((x) => x.id !== excludeId) : pool;
  if (candidates.length === 0) return null;

  const weights = candidates.map((item) => {
    const bucket = progressMap[item.id]?.bucket || 'new';
    return BUCKET_WEIGHTS[bucket] ?? BUCKET_WEIGHTS.solid;
  });

  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

export function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
