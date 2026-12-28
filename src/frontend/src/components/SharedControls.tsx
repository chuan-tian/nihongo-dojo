import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import {
  AUDIO_SPEED_OPTIONS,
  getAudioVolumeState,
  setAudioVolumeState,
  subscribeAudioVolume,
} from '../lib/studyUtils';

export interface ModalShellProps {
  title: React.ReactNode;
  onClose: () => void;
  maxWidthClass?: string;
  children: React.ReactNode;
}

export interface AudioSpeedSelectProps {
  value: number;
  onChange: (speed: number) => void;
  roundedClass?: string;
}

export interface SyncedAudioPlayerProps {
  src: string;
  speed?: number;
  className?: string;
}

export const ModalShell: React.FC<ModalShellProps> = ({
  title,
  onClose,
  maxWidthClass = 'max-w-lg',
  children,
}) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
    <div
      className={`dojo-card max-h-[92vh] w-full ${maxWidthClass} overflow-y-auto p-5`}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="m-0 text-base font-extrabold">{title}</h3>
        <button className="rounded-lg p-1 hover:opacity-75 cursor-pointer" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
      </div>
      {children}
    </div>
  </div>
);

export const AudioSpeedSelect: React.FC<AudioSpeedSelectProps> = ({
  value,
  onChange,
  roundedClass = 'rounded-lg',
}) => (
  <select
    aria-label="Audio Playback Speed"
    className={`${roundedClass} border px-2.5 py-1.5 text-xs font-bold`}
    style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
    value={value}
    onChange={(e) => onChange(Number(e.target.value))}
  >
    {AUDIO_SPEED_OPTIONS.map((sp) => (
      <option key={sp} value={sp}>
        {sp}x
      </option>
    ))}
  </select>
);

/**
 * Shared <audio controls> wrapper that preserves volume, mute state, and playback speed
 * across question transitions, tab switches, and page reloads.
 */
export const SyncedAudioPlayer: React.FC<SyncedAudioPlayerProps> = ({
  src,
  speed = 1.0,
  className = 'w-full',
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const applyingRef = useRef(false);

  const applySettingsToElement = (el: HTMLAudioElement | null) => {
    if (!el) return;
    const { volume, muted } = getAudioVolumeState();
    applyingRef.current = true;
    if (Math.abs(el.volume - volume) >= 0.001) el.volume = volume;
    if (el.muted !== muted) el.muted = muted;
    if (Math.abs(el.playbackRate - speed) >= 0.001) el.playbackRate = speed;
    applyingRef.current = false;
  };

  useEffect(() => {
    applySettingsToElement(audioRef.current);
  });

  useEffect(() => {
    return subscribeAudioVolume(({ volume, muted }) => {
      const el = audioRef.current;
      if (!el) return;
      applyingRef.current = true;
      if (Math.abs(el.volume - volume) >= 0.001) el.volume = volume;
      if (el.muted !== muted) el.muted = muted;
      applyingRef.current = false;
    });
  }, []);

  const handleVolumeChange = (e: React.SyntheticEvent<HTMLAudioElement>) => {
    if (applyingRef.current) return;
    const el = e.currentTarget;
    setAudioVolumeState(el.volume, el.muted, true);
  };

  return (
    <audio
      ref={audioRef}
      controls
      src={src}
      className={className}
      onLoadedMetadata={() => applySettingsToElement(audioRef.current)}
      onPlay={() => applySettingsToElement(audioRef.current)}
      onVolumeChange={handleVolumeChange}
    />
  );
};
