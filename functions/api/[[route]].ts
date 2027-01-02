// Full-parity Multi-User Cloudflare Pages Function + D1 adapter for Nihongo Dojo
// Strictly ordered: Imports -> Constants/Variables -> Interfaces/Types -> Functions
// Shares the canonical SQLite schema in src/backend/internal/database/schema.sql.

import personalMistakesData from '../../data/extracted/personal_mistakes.json';

const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=';
const SESSION_COOKIE = 'dojo_session';
const SESSION_MAX_AGE = 90 * 24 * 60 * 60;
const PBKDF2_ITERATIONS = 100000;
const USERNAME_REGEX = /^[a-zA-Z0-9_-]{3,64}$/;

const BUCKET_RANK: Record<string, number> = {
  new: 0,
  shaky: 1,
  learning: 2,
  solid: 3,
};

const STOP_WORDS = new Set([
  'what', 'is', 'the', 'difference', 'between', 'how', 'do', 'i', 'use', 'when', 'to',
  'in', 'japanese', 'have', 'learnt', 'learned', 'about', 'mean', 'meaning', 'of', 'and', 'or',
  '怎么用', '什么意思', '区别', '学过吗',
]);

const DEFAULT_FOCUS_TOPICS = [
  {
    tag: '自動詞 vs 他動詞',
    label_en: 'Intransitive vs. Transitive (自動詞 / 他動詞)',
    label_zh: '自动词 vs 他动词（が / を）',
    description_en: '20 verb pairs + が/を & ～ています/～てあります drills from your class handouts.',
    description_zh: '课堂讲义的20组自他动词配对，专攻 が/を 与 ～ています/～てあります。',
    pinned: 1,
    priority: 100,
  },
  {
    tag: 'ように vs ために',
    label_en: 'ように vs. ために (Purpose & Goals)',
    label_zh: 'ように vs ために（目的与目标）',
    description_en: 'L36 & L42 slides + Worksheet 42 volitional vs. non-volitional drills.',
    description_zh: '第36与42课幻灯片及练习纸：意志动词 vs 无意志动词辨析。',
    pinned: 0,
    priority: 90,
  },
  {
    tag: '尊敬語 vs 謙譲語',
    label_en: 'Keigo: 尊敬語 / 謙譲語 / 二重敬語',
    label_zh: '敬语：尊敬语、谦让语与二重敬语',
    description_en: 'L49–L50 Keigo forms and ICLS handout restriction rules.',
    description_zh: '第49–50课敬语变形与 ICLS 讲义禁止规则。',
    pinned: 0,
    priority: 80,
  },
  {
    tag: 'と・ば・たら',
    label_en: 'Conditionals: と・ば・たら・なら',
    label_zh: '条件句：と・ば・たら・なら',
    description_en: 'L23, L25, L35 conditional distinctions & intentional B-clause traps.',
    description_zh: '第23、25、35课条件句区别及后项意志表达限制。',
    pinned: 0,
    priority: 70,
  },
  {
    tag: 'particles',
    label_en: 'Core Particles (は / が / に / で / を / へ)',
    label_zh: '核心助词（は / が / に / で / を / へ）',
    description_en: 'Particle contrast drills sourced from your verified homework & 問題.',
    description_zh: '精选自手写作业与教材问题的助词对比训练。',
    pinned: 0,
    priority: 60,
  },
  {
    tag: '受身・使役',
    label_en: 'Passive & Causative (受身 / 使役)',
    label_zh: '被动态与使役态（受身 / 使役）',
    description_en: 'L37 Passive & L48 Causative forms and particle markers.',
    description_zh: '第37课被动态与第48课使役态的变形与助词。',
    pinned: 0,
    priority: 50,
  },
];

const DEFAULT_USER_PREFS: Record<string, string> = {
  theme: 'matcha',
  lang: 'en',
  furigana: 'on',
  lesson_min: '1',
  lesson_max: '50',
};

let schemaReady = false;
let cachedSlides: SlideIndexItem[] | null = null;
let cachedVocab: VocabIndexItem[] | null = null;

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch(statements: D1PreparedStatement[]): Promise<unknown[]>;
}

export interface Env {
  DB: D1Database;
  ASSETS: { fetch(input: RequestInfo | URL): Promise<Response> };
  GEMINI_API_KEY?: string;
  OWNER_USERNAME?: string;
  OWNER_PASSWORD?: string;
}

interface SessionUser {
  id: string;
  username: string;
  role: 'owner' | 'member';
}

interface SlideIndexItem {
  id: string;
  lesson: number | null;
  lesson_min?: number;
  lesson_max?: number;
  title: string;
  image_path: string;
  raw_text: string;
  grammar_tags: string[];
  summary_en: string;
  summary_zh: string;
  key_patterns: string[];
  search_hiragana?: string;
  search_romaji?: string;
  source_file: string;
  page_or_slide: number;
}

interface VocabIndexItem {
  id: string;
  lesson: number;
  kana: string;
  kanji: string | null;
  furigana: string;
  romaji: string;
  pos: string;
  meaning_en: string;
  meaning_zh: string;
  tags: string[];
}

async function ensureSchema(db: D1Database): Promise<void> {
  if (schemaReady) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      username_lower TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'member',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS item_progress (
      user_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      item_type TEXT NOT NULL,
      bucket TEXT NOT NULL DEFAULT 'new',
      correct_count INTEGER NOT NULL DEFAULT 0,
      wrong_count INTEGER NOT NULL DEFAULT 0,
      starred INTEGER NOT NULL DEFAULT 0,
      last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, item_id)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS focus_topics (
      user_id TEXT NOT NULL,
      tag TEXT NOT NULL,
      label_en TEXT NOT NULL,
      label_zh TEXT NOT NULL,
      description_en TEXT NOT NULL DEFAULT '',
      description_zh TEXT NOT NULL DEFAULT '',
      pinned INTEGER NOT NULL DEFAULT 0,
      priority INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, tag)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS custom_items (
      user_id TEXT NOT NULL,
      id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'vocab',
      lesson INTEGER NOT NULL DEFAULT 0,
      jp TEXT NOT NULL,
      furigana TEXT NOT NULL DEFAULT '',
      romaji TEXT NOT NULL DEFAULT '',
      en TEXT NOT NULL DEFAULT '',
      zh TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, id)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS translation_overrides (
      user_id TEXT NOT NULL,
      target_key TEXT NOT NULL,
      en TEXT NOT NULL DEFAULT '',
      zh TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, target_key)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS user_prefs (
      user_id TEXT NOT NULL,
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      PRIMARY KEY (user_id, key)
    )`),
  ]);
  schemaReady = true;
}

async function ensureUserDefaults(db: D1Database, userId: string): Promise<void> {
  const row = await db
    .prepare('SELECT COUNT(*) AS cnt FROM focus_topics WHERE user_id = ?')
    .bind(userId)
    .first<{ cnt: number }>();
  if (!row || Number(row.cnt) === 0) {
    const now = new Date().toISOString();
    await db.batch(
      DEFAULT_FOCUS_TOPICS.map((t) =>
        db
          .prepare(
            `INSERT OR IGNORE INTO focus_topics(user_id, tag, label_en, label_zh, description_en, description_zh, pinned, priority, updated_at)
             VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(userId, t.tag, t.label_en, t.label_zh, t.description_en, t.description_zh, t.pinned, t.priority, now)
      )
    );
  }
  await db.batch(
    Object.entries(DEFAULT_USER_PREFS).map(([k, v]) =>
      db.prepare('INSERT OR IGNORE INTO user_prefs(user_id, key, value) VALUES(?, ?, ?)').bind(userId, k, v)
    )
  );
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4);
  const b64 = (b64url + pad).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function randomBase64Url(numBytes: number): string {
  const bytes = new Uint8Array(numBytes);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const ha = await sha256Hex(a);
  const hb = await sha256Hex(b);
  let diff = 0;
  for (let i = 0; i < ha.length; i++) diff |= ha.charCodeAt(i) ^ hb.charCodeAt(i);
  return diff === 0;
}

async function hashPasswordPBKDF2(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS },
    key,
    256
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToBase64Url(salt)}$${bytesToBase64Url(new Uint8Array(bits))}`;
}

async function verifyPasswordPBKDF2(password: string, encoded: string): Promise<boolean> {
  const parts = encoded.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  if (!Number.isFinite(iterations) || iterations < 1000) return false;
  const salt = base64UrlToBytes(parts[2]);
  const expected = base64UrlToBytes(parts[3]);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    expected.length * 8
  );
  const actual = new Uint8Array(bits);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

function validateUsername(u: string): string | null {
  if (u.length < 3 || u.length > 64) return 'username must be 3–64 characters';
  if (!USERNAME_REGEX.test(u)) return 'username may only contain letters, numbers, underscores (_), and hyphens (-)';
  return null;
}

function validatePassword(p: string): string | null {
  const chars = Array.from(p).length;
  if (chars < 6 || p.length > 128) return 'password must be 6–128 characters';
  return null;
}

function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) out[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
  }
  return out;
}

function buildCookie(name: string, value: string, maxAge: number, secure: boolean): string {
  const parts = [`${name}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

async function authenticateRequest(db: D1Database, request: Request): Promise<{ user: SessionUser | null; rawToken: string }> {
  const cookies = parseCookies(request.headers.get('Cookie'));
  const rawToken = cookies[SESSION_COOKIE] || '';
  if (!rawToken) return { user: null, rawToken: '' };

  const tokenHash = await sha256Hex(rawToken);
  const nowISO = new Date().toISOString();
  const row = await db
    .prepare(
      `SELECT u.id, u.username, u.role, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`
    )
    .bind(tokenHash)
    .first<Record<string, unknown>>();
  if (!row) return { user: null, rawToken };
  if (String(row.expires_at) <= nowISO) {
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    return { user: null, rawToken };
  }
  const nextExp = new Date(Date.now() + SESSION_MAX_AGE * 1000).toISOString();
  await db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').bind(nextExp, tokenHash).run();
  return {
    rawToken,
    user: {
      id: String(row.id),
      username: String(row.username),
      role: row.role === 'owner' ? 'owner' : 'member',
    },
  };
}

async function createSessionCookieHeader(db: D1Database, userId: string, secure: boolean): Promise<string> {
  const rawToken = randomBase64Url(32);
  const tokenHash = await sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE * 1000).toISOString();
  await db
    .prepare('INSERT INTO sessions(token_hash, user_id, expires_at, created_at) VALUES(?, ?, ?, ?)')
    .bind(tokenHash, userId, expiresAt, new Date().toISOString())
    .run();
  return buildCookie(SESSION_COOKIE, rawToken, SESSION_MAX_AGE, secure);
}

async function loadSyllabusAssets(env: Env, originUrl: string): Promise<{ slides: SlideIndexItem[]; vocab: VocabIndexItem[] }> {
  if (!cachedSlides) {
    const res = await env.ASSETS.fetch(new URL('/data/extracted/slides.json', originUrl));
    cachedSlides = res.ok ? ((await res.json()) as SlideIndexItem[]) : [];
  }
  if (!cachedVocab) {
    const res = await env.ASSETS.fetch(new URL('/data/extracted/vocabulary.json', originUrl));
    cachedVocab = res.ok ? ((await res.json()) as VocabIndexItem[]) : [];
  }
  return { slides: cachedSlides, vocab: cachedVocab };
}

function extractSearchTerms(q: string): string[] {
  const cleaned = q
    .replace(/[?？！!,、。「」『』"'()・/]/g, ' ')
    .replace(/\bvs\b/gi, ' ')
    .toLowerCase();
  const out: string[] = [];
  for (const tok of cleaned.split(/\s+/)) {
    if (Array.from(tok).length >= 2 && !STOP_WORDS.has(tok)) {
      const norm = tok.replace(/m([bpm])/g, 'n$1');
      out.push(norm);
      if (norm !== tok) out.push(tok);
    }
  }
  if (out.length === 0 && q.trim() !== '') {
    out.push(q.trim().toLowerCase().replace(/m([bpm])/g, 'n$1'));
  }
  return out;
}

function searchSyllabus(query: string, slides: SlideIndexItem[], vocab: VocabIndexItem[]) {
  const terms = extractSearchTerms(query);
  const qLower = query.trim().toLowerCase();

  const sMatches: { item: SlideIndexItem; score: number }[] = [];
  for (const sl of slides) {
    const sHira = sl.search_hiragana || '';
    const sRomaji = (sl.search_romaji || '').toLowerCase();
    const hay = `${sl.title} ${(sl.grammar_tags || []).join(' ')} ${(sl.key_patterns || []).join(' ')} ${sl.summary_en} ${sl.summary_zh} ${sl.raw_text} ${sHira} ${sRomaji}`.toLowerCase();
    let score = 0;
    if (qLower && hay.includes(qLower)) score += 10;
    for (const t of terms) {
      for (const tag of sl.grammar_tags || []) {
        if (tag.toLowerCase().includes(t)) score += 6;
      }
      if (sl.title.toLowerCase().includes(t)) score += 4;
      if ((sHira && sHira.includes(t)) || (sRomaji && sRomaji.includes(t))) score += 5;
      if (sl.raw_text.toLowerCase().includes(t)) score += 3;
      if (hay.includes(t)) score += 1;
    }
    if (score >= 3) sMatches.push({ item: sl, score });
  }
  sMatches.sort((a, b) => b.score - a.score);

  const vMatches: { item: VocabIndexItem; score: number }[] = [];
  for (const v of vocab) {
    const kanji = (v.kanji || '').toLowerCase();
    const kana = v.kana.toLowerCase();
    const romaji = v.romaji.toLowerCase().replace(/\s+/g, '').replace(/m([bpm])/g, 'n$1');
    let score = 0;
    for (const t of terms) {
      if (kana === t || kanji === t || romaji === t) {
        score += 10;
      } else if (
        kana.includes(t) ||
        kanji.includes(t) ||
        romaji.includes(t) ||
        v.meaning_en.toLowerCase().includes(t) ||
        v.meaning_zh.toLowerCase().includes(t)
      ) {
        score += 3;
      }
    }
    if (score >= 3) vMatches.push({ item: v, score });
  }
  vMatches.sort((a, b) => b.score - a.score);

  return {
    topSlides: sMatches.slice(0, 4).map((m) => m.item),
    topVocab: vMatches.slice(0, 5).map((m) => m.item),
  };
}

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  const url = new URL(request.url);
  const path = url.pathname;
  const isSecure = url.protocol === 'https:';

  const json = (data: unknown, status = 200, extraHeaders?: HeadersInit) => {
    const headers = new Headers(extraHeaders);
    headers.set('Content-Type', 'application/json; charset=utf-8');
    headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
    return new Response(JSON.stringify(data), { status, headers });
  };

  const errJson = (status: number, code: string, message: string) =>
    json(
      {
        http_status_code: status,
        messages: [{ code, message, timestamp: new Date().toISOString() }],
      },
      status
    );

  await ensureSchema(env.DB);
  const { user, rawToken } = await authenticateRequest(env.DB, request);

  const ownerUsername = (env.OWNER_USERNAME || '').trim();
  const ownerPassword = env.OWNER_PASSWORD || '';
  const ownerEnabled = Boolean(ownerUsername && ownerPassword);

  if (path === '/api/health') {
    const { slides, vocab } = await loadSyllabusAssets(env, request.url);
    return json({
      ok: true,
      slides_indexed: slides.length,
      vocab_indexed: vocab.length,
      gemini_enabled: Boolean(env.GEMINI_API_KEY && user?.role === 'owner'),
    });
  }

  if (path === '/api/auth/me' && request.method === 'GET') {
    return json({
      authenticated: Boolean(user),
      user: user || undefined,
    });
  }

  if (path === '/api/auth/register' && request.method === 'POST') {
    const body = (await request.json()) as { username?: string; password?: string };
    const username = (body.username || '').trim();
    const password = body.password || '';
    const uErr = validateUsername(username);
    if (uErr) return errJson(400, 'BAD_USER_INPUT', uErr);
    const pErr = validatePassword(password);
    if (pErr) return errJson(400, 'BAD_USER_INPUT', pErr);

    const lower = username.toLowerCase();
    if (ownerUsername && lower === ownerUsername.toLowerCase()) {
      return errJson(409, 'CONFLICT', 'username is already taken');
    }
    const existing = await env.DB.prepare('SELECT id FROM users WHERE username_lower = ?').bind(lower).first();
    if (existing) return errJson(409, 'CONFLICT', 'username is already taken');

    const memberId = `u-${randomBase64Url(12)}`;
    const pwHash = await hashPasswordPBKDF2(password);
    const now = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO users(id, username, username_lower, password_hash, role, created_at, updated_at)
       VALUES(?, ?, ?, ?, 'member', ?, ?)`
    )
      .bind(memberId, username, lower, pwHash, now, now)
      .run();
    await ensureUserDefaults(env.DB, memberId);
    const setCookie = await createSessionCookieHeader(env.DB, memberId, isSecure);
    return json({ id: memberId, username, role: 'member' }, 200, { 'Set-Cookie': setCookie });
  }

  if (path === '/api/auth/login' && request.method === 'POST') {
    const body = (await request.json()) as { username?: string; password?: string };
    const username = (body.username || '').trim();
    const password = body.password || '';
    if (!username || !password) return errJson(400, 'BAD_USER_INPUT', 'username and password are required');

    if (ownerEnabled && username.toLowerCase() === ownerUsername.toLowerCase()) {
      if (!(await constantTimeEqual(password, ownerPassword))) {
        return errJson(401, 'UNAUTHORIZED', 'invalid username or password');
      }
      const now = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO users(id, username, username_lower, password_hash, role, created_at, updated_at)
         VALUES('owner', ?, ?, '', 'owner', ?, ?)
         ON CONFLICT(id) DO UPDATE SET username=excluded.username, username_lower=excluded.username_lower, role='owner', updated_at=excluded.updated_at`
      )
        .bind(ownerUsername, ownerUsername.toLowerCase(), now, now)
        .run();
      await ensureUserDefaults(env.DB, 'owner');
      const setCookie = await createSessionCookieHeader(env.DB, 'owner', isSecure);
      return json({ id: 'owner', username: ownerUsername, role: 'owner' }, 200, { 'Set-Cookie': setCookie });
    }

    const row = await env.DB.prepare(
      `SELECT id, username, password_hash FROM users WHERE role = 'member' AND username_lower = ?`
    )
      .bind(username.toLowerCase())
      .first<{ id: string; username: string; password_hash: string }>();
    if (!row || !(await verifyPasswordPBKDF2(password, row.password_hash))) {
      return errJson(401, 'UNAUTHORIZED', 'invalid username or password');
    }
    const setCookie = await createSessionCookieHeader(env.DB, row.id, isSecure);
    return json({ id: row.id, username: row.username, role: 'member' }, 200, { 'Set-Cookie': setCookie });
  }

  if (path === '/api/auth/password' && request.method === 'POST') {
    if (!user) return errJson(401, 'UNAUTHORIZED', 'authentication required');
    if (user.role === 'owner') return errJson(403, 'FORBIDDEN', 'owner password is managed via OWNER_PASSWORD in .env');
    const body = (await request.json()) as { current_password?: string; new_password?: string };
    const pErr = validatePassword(body.new_password || '');
    if (pErr) return errJson(400, 'BAD_USER_INPUT', pErr);

    const row = await env.DB.prepare('SELECT password_hash FROM users WHERE id = ?')
      .bind(user.id)
      .first<{ password_hash: string }>();
    if (!row || !(await verifyPasswordPBKDF2(body.current_password || '', row.password_hash))) {
      return errJson(401, 'UNAUTHORIZED', 'current password is incorrect');
    }
    const newHash = await hashPasswordPBKDF2(body.new_password || '');
    await env.DB.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
      .bind(newHash, new Date().toISOString(), user.id)
      .run();
    return json({ updated: true });
  }

  if (path === '/api/auth/logout' && request.method === 'POST') {
    if (rawToken) {
      await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(rawToken)).run();
    }
    return json({ logged_out: true }, 200, { 'Set-Cookie': buildCookie(SESSION_COOKIE, '', 0, isSecure) });
  }

  if (path === '/api/mistakes' && request.method === 'GET') {
    if (user?.role !== 'owner') return json([]);
    return json(personalMistakesData);
  }

  if (path === '/api/chat' && request.method === 'POST') {
    const req = (await request.json()) as { question?: string; lang?: string; gemini_api_key?: string };
    if (!req.question || !req.question.trim()) return errJson(400, 'BAD_USER_INPUT', 'question is required');
    const lang = req.lang === 'zh' ? 'zh' : 'en';

    const { slides, vocab } = await loadSyllabusAssets(env, request.url);
    const { topSlides, topVocab } = searchSyllabus(req.question, slides, vocab);

    const lessonSet = new Set<number>();
    for (const sl of topSlides) if (sl.lesson && sl.lesson > 0) lessonSet.add(sl.lesson);
    for (const v of topVocab) if (v.lesson > 0) lessonSet.add(v.lesson);
    const lessons = Array.from(lessonSet).sort((a, b) => a - b);
    const found = topSlides.length > 0 || topVocab.length > 0;

    const visitorKey = (req.gemini_api_key || '').trim();
    const geminiKey = visitorKey || (user?.role === 'owner' ? (env.GEMINI_API_KEY || '').trim() : '');
    if (geminiKey) {
      try {
        const lines: string[] = [
          'You are a friendly Japanese tutor (Sensei) for a learner who has completed Minna no Nihongo Lessons 1–50.',
          lang === 'zh'
            ? 'Reply in clear, encouraging Simplified Chinese (简体中文) with Japanese examples.'
            : 'Reply in clear, encouraging English with Japanese examples.',
        ];
        if (found) {
          lines.push(
            `The learner's L1–L50 class materials matched Lessons [${lessons.join(', ')}]. Cite those exact lesson numbers and align with the class slides below:`
          );
          for (const sl of topSlides) {
            lines.push(`- ${sl.title}: ${sl.summary_en} | Patterns: ${(sl.key_patterns || []).join('; ')}`);
          }
          for (const v of topVocab) {
            lines.push(`- Vocab L${v.lesson}: ${v.kana} (${v.romaji}) = ${v.meaning_en} / ${v.meaning_zh}`);
          }
        } else {
          lines.push(
            "This topic was NOT found in the learner's L1–L50 class materials. Start by clearly stating they haven't learnt it in L1–L50 yet, then teach it clearly and concisely with 2 simple examples."
          );
        }
        lines.push(`\nLearner's question: ${req.question}`);

        const resp = await fetch(`${GEMINI_ENDPOINT}${encodeURIComponent(geminiKey)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: lines.join('\n') }] }] }),
        });
        if (resp.ok) {
          const parsed = (await resp.json()) as {
            candidates?: { content?: { parts?: { text?: string }[] } }[];
          };
          const aiText = parsed.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
          if (aiText) {
            return json({
              found_in_syllabus: found,
              lessons,
              answer: aiText,
              source: 'gemini_free_tier',
              matched_slides: topSlides,
              matched_vocab: topVocab,
            });
          }
        }
      } catch {
        // Fall back cleanly to local L1-L50 Syllabus RAG
      }
    }

    let answer = '';
    if (found) {
      if (lang === 'zh') {
        answer = '已在你的 L1–L50 课堂资料中找到相关内容：\n\n';
        for (const sl of topSlides) answer += `• **${sl.title}**：${sl.summary_zh}\n`;
        if (topVocab.length > 0) {
          answer += '\n相关词汇：\n';
          for (const v of topVocab) {
            const surf = v.kanji ? `${v.kanji}（${v.kana}）` : v.kana;
            answer += `• L${v.lesson} ${surf} — ${v.meaning_zh}\n`;
          }
        }
      } else {
        answer = 'Found in your L1–L50 class materials:\n\n';
        for (const sl of topSlides) answer += `• **${sl.title}**: ${sl.summary_en}\n`;
        if (topVocab.length > 0) {
          answer += '\nMatching vocabulary:\n';
          for (const v of topVocab) {
            const surf = v.kanji ? `${v.kanji} (${v.kana})` : v.kana;
            answer += `• L${v.lesson} ${surf} — ${v.meaning_en}\n`;
          }
        }
      }
    } else {
      answer =
        lang === 'zh'
          ? '你目前在 L1–L50 课堂资料中还没有学过这个语法或词汇。（如需免费 AI 讲解未学过的内容，可点击右上角「🔑 Gemini Key」填入你自己的免费 Google AI Studio API Key，仅保存在你的本地浏览器中。）'
          : 'You haven\'t learnt this in your L1–L50 class materials yet. (To have AI Sensei teach unlearnt grammar for $0, click "🔑 Gemini Key" above to enter your own free Google AI Studio API key — stored strictly in your browser.)';
    }

    return json({
      found_in_syllabus: found,
      lessons,
      answer,
      source: 'local_syllabus_rag',
      matched_slides: topSlides,
      matched_vocab: topVocab,
    });
  }

  if (!user) return errJson(401, 'UNAUTHORIZED', 'authentication required');
  await ensureUserDefaults(env.DB, user.id);

  if (path === '/api/prefs' && request.method === 'GET') {
    const { results } = await env.DB.prepare('SELECT key, value FROM user_prefs WHERE user_id = ?')
      .bind(user.id)
      .all<{ key: string; value: string }>();
    const out: Record<string, string> = {};
    for (const r of results) out[r.key] = r.value;
    return json(out);
  }
  if (path === '/api/prefs' && request.method === 'POST') {
    const body = (await request.json()) as Record<string, string>;
    const stmts = Object.entries(body).map(([k, v]) =>
      env.DB.prepare(
        'INSERT INTO user_prefs(user_id, key, value) VALUES(?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value=excluded.value'
      ).bind(user.id, k, v)
    );
    if (stmts.length > 0) await env.DB.batch(stmts);
    const { results } = await env.DB.prepare('SELECT key, value FROM user_prefs WHERE user_id = ?')
      .bind(user.id)
      .all<{ key: string; value: string }>();
    const out: Record<string, string> = {};
    for (const r of results) out[r.key] = r.value;
    return json(out);
  }

  if (path === '/api/progress' && request.method === 'GET') {
    const itemType = url.searchParams.get('type') || '';
    const stmt = itemType
      ? env.DB.prepare(
          'SELECT item_id, item_type, bucket, correct_count, wrong_count, starred, last_seen_at FROM item_progress WHERE user_id = ? AND item_type = ?'
        ).bind(user.id, itemType)
      : env.DB.prepare(
          'SELECT item_id, item_type, bucket, correct_count, wrong_count, starred, last_seen_at FROM item_progress WHERE user_id = ?'
        ).bind(user.id);
    const { results } = await stmt.all<Record<string, unknown>>();
    return json(
      results.map((r) => ({
        item_id: String(r.item_id),
        item_type: String(r.item_type),
        bucket: String(r.bucket),
        correct_count: Number(r.correct_count),
        wrong_count: Number(r.wrong_count),
        starred: Number(r.starred) === 1,
        last_seen_at: String(r.last_seen_at),
      }))
    );
  }

  if (path === '/api/progress' && request.method === 'POST') {
    const body = (await request.json()) as {
      item_id?: string;
      item_type?: string;
      correct?: boolean;
      starred?: boolean;
    };
    if (!body.item_id) return errJson(400, 'BAD_USER_INPUT', 'item_id is required');
    const itemType = body.item_type || 'vocab';

    const existing = await env.DB.prepare(
      'SELECT item_id, item_type, bucket, correct_count, wrong_count, starred, last_seen_at FROM item_progress WHERE user_id = ? AND item_id = ?'
    )
      .bind(user.id, body.item_id)
      .first<Record<string, unknown>>();

    let bucket = existing ? String(existing.bucket) : 'new';
    let correctCount = existing ? Number(existing.correct_count) : 0;
    let wrongCount = existing ? Number(existing.wrong_count) : 0;
    let starred = existing ? Number(existing.starred) === 1 : false;

    if (typeof body.starred === 'boolean') {
      starred = body.starred;
    } else if (body.correct) {
      correctCount++;
      if (bucket === 'shaky') {
        bucket = 'learning';
      } else if (correctCount >= 3 && correctCount > wrongCount) {
        bucket = 'solid';
      } else {
        bucket = 'learning';
      }
    } else {
      wrongCount++;
      bucket = 'shaky';
    }
    const lastSeenAt = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO item_progress(user_id, item_id, item_type, bucket, correct_count, wrong_count, starred, last_seen_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, item_id) DO UPDATE SET
         item_type=excluded.item_type, bucket=excluded.bucket, correct_count=excluded.correct_count,
         wrong_count=excluded.wrong_count, starred=excluded.starred, last_seen_at=excluded.last_seen_at`
    )
      .bind(user.id, body.item_id, itemType, bucket, correctCount, wrongCount, starred ? 1 : 0, lastSeenAt)
      .run();

    return json({
      item_id: body.item_id,
      item_type: itemType,
      bucket,
      correct_count: correctCount,
      wrong_count: wrongCount,
      starred,
      last_seen_at: lastSeenAt,
    });
  }

  if (path === '/api/progress/merge' && request.method === 'POST') {
    const body = (await request.json()) as {
      progress?: {
        item_id: string;
        item_type: string;
        bucket: string;
        correct_count: number;
        wrong_count: number;
        starred: boolean;
        last_seen_at: string;
      }[];
      custom_items?: {
        id?: string;
        kind?: string;
        lesson?: number;
        jp: string;
        furigana?: string;
        romaji?: string;
        en?: string;
        zh?: string;
        notes?: string;
        tags?: string[];
        created_at?: string;
      }[];
      translations?: Record<string, { target_key: string; en: string; zh: string }>;
      pinned_tags?: string[];
      prefs?: Record<string, string>;
    };

    for (const gp of body.progress || []) {
      if (!gp.item_id) continue;
      const ex = await env.DB.prepare(
        'SELECT bucket, correct_count, wrong_count, starred, last_seen_at FROM item_progress WHERE user_id = ? AND item_id = ?'
      )
        .bind(user.id, gp.item_id)
        .first<Record<string, unknown>>();
      const mergedCorrect = gp.correct_count + (ex ? Number(ex.correct_count) : 0);
      const mergedWrong = gp.wrong_count + (ex ? Number(ex.wrong_count) : 0);
      const mergedStar = gp.starred || (ex ? Number(ex.starred) === 1 : false);
      const exBucket = ex ? String(ex.bucket) : 'new';
      const mergedBucket = (BUCKET_RANK[exBucket] ?? 0) > (BUCKET_RANK[gp.bucket] ?? 0) ? exBucket : gp.bucket || 'learning';
      const mergedSeen = ex && String(ex.last_seen_at) > gp.last_seen_at ? String(ex.last_seen_at) : gp.last_seen_at || new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO item_progress(user_id, item_id, item_type, bucket, correct_count, wrong_count, starred, last_seen_at)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, item_id) DO UPDATE SET
           item_type=excluded.item_type, bucket=excluded.bucket, correct_count=excluded.correct_count,
           wrong_count=excluded.wrong_count, starred=excluded.starred, last_seen_at=excluded.last_seen_at`
      )
        .bind(user.id, gp.item_id, gp.item_type || 'vocab', mergedBucket, mergedCorrect, mergedWrong, mergedStar ? 1 : 0, mergedSeen)
        .run();
    }

    for (const ci of body.custom_items || []) {
      if (!ci.jp) continue;
      const id = ci.id || `custom-${Date.now()}`;
      await env.DB.prepare(
        `INSERT INTO custom_items(user_id, id, kind, lesson, jp, furigana, romaji, en, zh, notes, tags_json, created_at)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, id) DO UPDATE SET
           kind=excluded.kind, lesson=excluded.lesson, jp=excluded.jp, furigana=excluded.furigana,
           romaji=excluded.romaji, en=excluded.en, zh=excluded.zh, notes=excluded.notes, tags_json=excluded.tags_json`
      )
        .bind(
          user.id,
          id,
          ci.kind || 'vocab',
          ci.lesson ?? 0,
          ci.jp,
          ci.furigana || '',
          ci.romaji || '',
          ci.en || '',
          ci.zh || '',
          ci.notes || '',
          JSON.stringify(ci.tags || []),
          ci.created_at || new Date().toISOString()
        )
        .run();
    }

    if (body.translations) {
      const now = new Date().toISOString();
      for (const ov of Object.values(body.translations)) {
        if (!ov.target_key) continue;
        await env.DB.prepare(
          `INSERT INTO translation_overrides(user_id, target_key, en, zh, updated_at)
           VALUES(?, ?, ?, ?, ?)
           ON CONFLICT(user_id, target_key) DO UPDATE SET en=excluded.en, zh=excluded.zh, updated_at=excluded.updated_at`
        )
          .bind(user.id, ov.target_key, ov.en || '', ov.zh || '', now)
          .run();
      }
    }

    for (const tag of body.pinned_tags || []) {
      await env.DB.prepare('UPDATE focus_topics SET pinned = 1, updated_at = ? WHERE user_id = ? AND tag = ?')
        .bind(new Date().toISOString(), user.id, tag)
        .run();
    }

    if (body.prefs) {
      const stmts = Object.entries(body.prefs).map(([k, v]) =>
        env.DB.prepare(
          'INSERT INTO user_prefs(user_id, key, value) VALUES(?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value=excluded.value'
        ).bind(user.id, k, v)
      );
      if (stmts.length > 0) await env.DB.batch(stmts);
    }

    return json({ merged: true });
  }

  const listFocusTopics = async () => {
    const { results } = await env.DB.prepare(
      'SELECT tag, label_en, label_zh, description_en, description_zh, pinned, priority, updated_at FROM focus_topics WHERE user_id = ? ORDER BY pinned DESC, priority DESC, tag ASC'
    )
      .bind(user.id)
      .all<Record<string, unknown>>();
    return results.map((r) => ({
      tag: String(r.tag),
      label_en: String(r.label_en),
      label_zh: String(r.label_zh),
      description_en: String(r.description_en),
      description_zh: String(r.description_zh),
      pinned: Number(r.pinned) === 1,
      priority: Number(r.priority),
      updated_at: String(r.updated_at),
    }));
  };

  if (path === '/api/focus-topics' && request.method === 'GET') {
    return json(await listFocusTopics());
  }
  if (path === '/api/focus-topics' && request.method === 'POST') {
    const t = (await request.json()) as {
      tag?: string;
      label_en?: string;
      label_zh?: string;
      description_en?: string;
      description_zh?: string;
      pinned?: boolean;
      priority?: number;
    };
    if (!t.tag || !t.tag.trim()) return errJson(400, 'BAD_USER_INPUT', 'tag is required');
    const now = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO focus_topics(user_id, tag, label_en, label_zh, description_en, description_zh, pinned, priority, updated_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, tag) DO UPDATE SET
         label_en=excluded.label_en, label_zh=excluded.label_zh, description_en=excluded.description_en,
         description_zh=excluded.description_zh, pinned=excluded.pinned, priority=excluded.priority, updated_at=excluded.updated_at`
    )
      .bind(user.id, t.tag, t.label_en || t.tag, t.label_zh || t.tag, t.description_en || '', t.description_zh || '', t.pinned ? 1 : 0, t.priority ?? 50, now)
      .run();
    return json({ ...t, updated_at: now });
  }
  if (path === '/api/focus-topics/pin' && request.method === 'POST') {
    const body = (await request.json()) as { tag?: string; pinned?: boolean };
    if (!body.tag) return errJson(400, 'BAD_USER_INPUT', 'tag required');
    await env.DB.prepare('UPDATE focus_topics SET pinned = ?, updated_at = ? WHERE user_id = ? AND tag = ?')
      .bind(body.pinned ? 1 : 0, new Date().toISOString(), user.id, body.tag)
      .run();
    return json(await listFocusTopics());
  }

  if (path === '/api/custom-items' && request.method === 'GET') {
    const { results } = await env.DB.prepare(
      'SELECT id, kind, lesson, jp, furigana, romaji, en, zh, notes, tags_json, created_at FROM custom_items WHERE user_id = ? ORDER BY created_at DESC'
    )
      .bind(user.id)
      .all<Record<string, unknown>>();
    return json(
      results.map((r) => {
        let tags: string[] = [];
        try {
          tags = JSON.parse(String(r.tags_json || '[]'));
        } catch {
          tags = [];
        }
        return {
          id: String(r.id),
          kind: String(r.kind),
          lesson: Number(r.lesson),
          jp: String(r.jp),
          furigana: String(r.furigana),
          romaji: String(r.romaji),
          en: String(r.en),
          zh: String(r.zh),
          notes: String(r.notes),
          tags: Array.isArray(tags) ? tags : [],
          created_at: String(r.created_at),
        };
      })
    );
  }
  if (path === '/api/custom-items' && request.method === 'POST') {
    const item = (await request.json()) as {
      id?: string;
      kind?: string;
      lesson?: number;
      jp?: string;
      furigana?: string;
      romaji?: string;
      en?: string;
      zh?: string;
      notes?: string;
      tags?: string[];
      created_at?: string;
    };
    if (!item.jp || !item.jp.trim()) return errJson(400, 'BAD_USER_INPUT', 'jp text required');
    const saved = {
      id: item.id || `custom-${Date.now()}`,
      kind: item.kind || 'vocab',
      lesson: item.lesson ?? 0,
      jp: item.jp,
      furigana: item.furigana || '',
      romaji: item.romaji || '',
      en: item.en || '',
      zh: item.zh || '',
      notes: item.notes || '',
      tags: Array.isArray(item.tags) ? item.tags : [],
      created_at: item.created_at || new Date().toISOString(),
    };
    await env.DB.prepare(
      `INSERT INTO custom_items(user_id, id, kind, lesson, jp, furigana, romaji, en, zh, notes, tags_json, created_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, id) DO UPDATE SET
         kind=excluded.kind, lesson=excluded.lesson, jp=excluded.jp, furigana=excluded.furigana,
         romaji=excluded.romaji, en=excluded.en, zh=excluded.zh, notes=excluded.notes, tags_json=excluded.tags_json`
    )
      .bind(
        user.id,
        saved.id,
        saved.kind,
        saved.lesson,
        saved.jp,
        saved.furigana,
        saved.romaji,
        saved.en,
        saved.zh,
        saved.notes,
        JSON.stringify(saved.tags),
        saved.created_at
      )
      .run();
    return json(saved);
  }
  if (path.startsWith('/api/custom-items/') && request.method === 'DELETE') {
    const id = decodeURIComponent(path.slice('/api/custom-items/'.length));
    await env.DB.prepare('DELETE FROM custom_items WHERE user_id = ? AND id = ?').bind(user.id, id).run();
    return json({ deleted: true });
  }

  if (path === '/api/translations' && request.method === 'GET') {
    const { results } = await env.DB.prepare(
      'SELECT target_key, en, zh, updated_at FROM translation_overrides WHERE user_id = ?'
    )
      .bind(user.id)
      .all<{ target_key: string; en: string; zh: string; updated_at: string }>();
    const out: Record<string, unknown> = {};
    for (const r of results) out[r.target_key] = r;
    return json(out);
  }
  if (path === '/api/translations' && request.method === 'POST') {
    const body = (await request.json()) as { target_key?: string; en?: string; zh?: string };
    if (!body.target_key || !body.target_key.trim()) return errJson(400, 'BAD_USER_INPUT', 'target_key required');
    const now = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO translation_overrides(user_id, target_key, en, zh, updated_at)
       VALUES(?, ?, ?, ?, ?)
       ON CONFLICT(user_id, target_key) DO UPDATE SET en=excluded.en, zh=excluded.zh, updated_at=excluded.updated_at`
    )
      .bind(user.id, body.target_key, body.en || '', body.zh || '', now)
      .run();
    return json({ target_key: body.target_key, en: body.en || '', zh: body.zh || '', updated_at: now });
  }

  return errJson(404, 'NOT_FOUND', 'Not found');
};
