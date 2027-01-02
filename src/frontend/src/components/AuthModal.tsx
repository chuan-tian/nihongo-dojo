import React, { useState } from 'react';
import { KeyRound, LogIn, UserPlus } from 'lucide-react';
import { api } from '../lib/api';
import type { AuthUser, LangMode } from '../types';
import { ModalShell } from './SharedControls';

const USERNAME_PATTERN = /^[a-zA-Z0-9_-]{3,64}$/;

type AuthMode = 'login' | 'register';

export interface AuthModalProps {
  lang: LangMode;
  onClose: () => void;
  onSignedIn: (user: AuthUser) => Promise<void>;
}

export interface ChangePasswordModalProps {
  lang: LangMode;
  username: string;
  onClose: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ lang, onClose, onSignedIn }) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError('');

    const cleanUser = username.trim();
    if (mode === 'register') {
      if (!USERNAME_PATTERN.test(cleanUser)) {
        setError(
          lang === 'zh'
            ? '用户名需为 3–64 位字母、数字、下划线(_)或连字符(-)'
            : 'Username must be 3–64 letters, numbers, underscores (_), or hyphens (-)'
        );
        return;
      }
      if (Array.from(password).length < 6 || password.length > 128) {
        setError(lang === 'zh' ? '密码长度需为 6–128 位' : 'Password must be 6–128 characters');
        return;
      }
      if (password !== confirmPassword) {
        setError(lang === 'zh' ? '两次输入的密码不一致' : 'Passwords do not match');
        return;
      }
    }

    setBusy(true);
    try {
      const user =
        mode === 'login'
          ? await api.loginUser(cleanUser, password)
          : await api.registerUser(cleanUser, password);
      await onSignedIn(user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      title={lang === 'zh' ? '账号登录 / 注册' : 'Sign In or Create Account'}
      onClose={onClose}
      maxWidthClass="max-w-md"
    >
      <p className="mt-0 mb-3 text-xs" style={{ color: 'var(--muted)' }}>
        {lang === 'zh'
          ? '访客模式下的本地学习进度将在登录或注册后自动合并到你的个人账号中。'
          : 'Any guest progress in this browser will automatically merge into your account upon sign-in.'}
      </p>

      <div
        className="mb-4 grid grid-cols-2 rounded-xl border p-1"
        style={{ borderColor: 'var(--border)', background: 'var(--surface-soft)' }}
      >
        <button
          type="button"
          onClick={() => {
            setMode('login');
            setError('');
          }}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold cursor-pointer"
          style={{
            background: mode === 'login' ? 'var(--primary)' : 'transparent',
            color: mode === 'login' ? 'var(--primary-text)' : 'var(--muted)',
          }}
        >
          <LogIn size={13} /> {lang === 'zh' ? '登录' : 'Sign In'}
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('register');
            setError('');
          }}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold cursor-pointer"
          style={{
            background: mode === 'register' ? 'var(--primary)' : 'transparent',
            color: mode === 'register' ? 'var(--primary-text)' : 'var(--muted)',
          }}
        >
          <UserPlus size={13} /> {lang === 'zh' ? '创建账号' : 'Create Account'}
        </button>
      </div>

      {error && (
        <div
          className="mb-3 rounded-xl border px-3 py-2 text-xs font-semibold"
          style={{ borderColor: '#dc2626', background: 'rgba(220,38,38,0.1)', color: '#dc2626' }}
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label className="mb-1 block text-xs font-bold">
            {lang === 'zh' ? '用户名' : 'Username'}
          </label>
          <input
            type="text"
            required
            maxLength={64}
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder={mode === 'register' ? 'e.g. ken_01' : ''}
            className="w-full rounded-xl border px-3 py-2 text-sm"
            style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
          />
          {mode === 'register' && (
            <div className="mt-1 text-[11px]" style={{ color: 'var(--muted)' }}>
              {lang === 'zh'
                ? '3–64 位字母、数字、下划线(_)或连字符(-)，不区分大小写唯一'
                : '3–64 characters: letters, numbers, underscore (_), or hyphen (-)'}
            </div>
          )}
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold">
            {lang === 'zh' ? '密码' : 'Password'}
          </label>
          <input
            type="password"
            required
            maxLength={128}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={mode === 'register' ? (lang === 'zh' ? '至少 6 位字符' : '6–128 characters') : ''}
            className="w-full rounded-xl border px-3 py-2 text-sm"
            style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
          />
        </div>

        {mode === 'register' && (
          <div>
            <label className="mb-1 block text-xs font-bold">
              {lang === 'zh' ? '确认密码' : 'Confirm Password'}
            </label>
            <input
              type="password"
              required
              maxLength={128}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-xl border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
            />
          </div>
        )}

        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-xl py-2.5 text-sm font-extrabold cursor-pointer"
          style={{ background: 'var(--primary)', color: 'var(--primary-text)' }}
        >
          {busy
            ? lang === 'zh'
              ? '处理中...'
              : 'Please wait...'
            : mode === 'login'
              ? lang === 'zh'
                ? '登录'
                : 'Sign In'
              : lang === 'zh'
                ? '创建账号并登录'
                : 'Create Account & Sign In'}
        </button>
      </form>
    </ModalShell>
  );
};

export const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({ lang, username, onClose }) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError('');

    if (Array.from(newPassword).length < 6 || newPassword.length > 128) {
      setError(lang === 'zh' ? '新密码长度需为 6–128 位' : 'New password must be 6–128 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(lang === 'zh' ? '两次输入的新密码不一致' : 'New passwords do not match');
      return;
    }

    setBusy(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update password');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      title={lang === 'zh' ? `修改密码（${username}）` : `Change Password (${username})`}
      onClose={onClose}
      maxWidthClass="max-w-md"
    >
      {done ? (
        <div className="space-y-3">
          <div
            className="rounded-xl p-3 text-sm font-bold"
            style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}
          >
            ✅ {lang === 'zh' ? '密码已成功更新！' : 'Your password has been updated!'}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-xl py-2 text-sm font-extrabold cursor-pointer"
            style={{ background: 'var(--primary)', color: 'var(--primary-text)' }}
          >
            {lang === 'zh' ? '完成' : 'Done'}
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3">
          {error && (
            <div
              className="rounded-xl border px-3 py-2 text-xs font-semibold"
              style={{ borderColor: '#dc2626', background: 'rgba(220,38,38,0.1)', color: '#dc2626' }}
            >
              {error}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-bold">
              {lang === 'zh' ? '当前密码' : 'Current Password'}
            </label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-xl border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold">
              {lang === 'zh' ? '新密码（6–128 位）' : 'New Password (6–128 characters)'}
            </label>
            <input
              type="password"
              required
              maxLength={128}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-xl border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold">
              {lang === 'zh' ? '确认新密码' : 'Confirm New Password'}
            </label>
            <input
              type="password"
              required
              maxLength={128}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-xl border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-extrabold cursor-pointer"
            style={{ background: 'var(--primary)', color: 'var(--primary-text)' }}
          >
            <KeyRound size={15} />
            <span>{busy ? (lang === 'zh' ? '保存中...' : 'Updating...') : lang === 'zh' ? '更新密码' : 'Update Password'}</span>
          </button>
        </form>
      )}
    </ModalShell>
  );
};
