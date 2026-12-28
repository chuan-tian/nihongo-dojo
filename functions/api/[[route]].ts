// Full-parity Cloudflare Pages Function + D1 adapter for Nihongo Dojo (Option B: 24/7 Private Cloud)
// Strictly ordered: Constants/Variables -> Interfaces -> Functions
// Shares the canonical SQLite schema in src/backend/internal/database/schema.sql.

const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=';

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

let seeded = false;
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

async function ensureSeeded(db: D1Database): Promise<void> {
  if (seeded) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS item_progress (
      item_id TEXT PRIMARY KEY,
      item_type TEXT NOT NULL,
      bucket TEXT NOT NULL DEFAULT 'new',
      correct_count INTEGER NOT NULL DEFAULT 0,
      wrong_count INTEGER NOT NULL DEFAULT 0,
      starred INTEGER NOT NULL DEFAULT 0,
      last_seen_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS focus_topics (
      tag TEXT PRIMARY KEY,
      label_en TEXT NOT NULL,
      label_zh TEXT NOT NULL,
      description_en TEXT NOT NULL DEFAULT '',
      description_zh TEXT NOT NULL DEFAULT '',
      pinned INTEGER NOT NULL DEFAULT 0,
      priority INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS custom_items (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL DEFAULT 'vocab',
      lesson INTEGER NOT NULL DEFAULT 0,
      jp TEXT NOT NULL,
      furigana TEXT NOT NULL DEFAULT '',
      romaji TEXT NOT NULL DEFAULT '',
      en TEXT NOT NULL DEFAULT '',
      zh TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS translation_overrides (
      target_key TEXT PRIMARY KEY,
      en TEXT NOT NULL DEFAULT '',
      zh TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS user_prefs (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )`),
  ]);

  const countRow = await db.prepare('SELECT COUNT(*) AS cnt FROM focus_topics').first<{ cnt: number }>();
  if (!countRow || Number(countRow.cnt) === 0) {
    const now = new Date().toISOString();
    await db.batch(
      DEFAULT_FOCUS_TOPICS.map((t) =>
        db
          .prepare(
            `INSERT OR IGNORE INTO focus_topics(tag, label_en, label_zh, description_en, description_zh, pinned, priority, updated_at)
             VALUES(?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(t.tag, t.label_en, t.label_zh, t.description_en, t.description_zh, t.pinned, t.priority, now)
      )
    );
  }

  await db.batch(
    Object.entries(DEFAULT_USER_PREFS).map(([k, v]) =>
      db.prepare('INSERT OR IGNORE INTO user_prefs(key, value) VALUES(?, ?)').bind(k, v)
    )
  );
  seeded = true;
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
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });

  await ensureSeeded(env.DB);

  if (path === '/api/health') {
    return json({ ok: true, runtime: 'cloudflare-pages-d1', gemini_enabled: Boolean(env.GEMINI_API_KEY) });
  }

  if (path === '/api/prefs' && request.method === 'GET') {
    const { results } = await env.DB.prepare('SELECT key, value FROM user_prefs').all<{ key: string; value: string }>();
    const out: Record<string, string> = {};
    for (const r of results) out[r.key] = r.value;
    return json(out);
  }
  if (path === '/api/prefs' && request.method === 'POST') {
    const body = (await request.json()) as Record<string, string>;
    const stmts = Object.entries(body).map(([k, v]) =>
      env.DB.prepare('INSERT INTO user_prefs(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(k, v)
    );
    if (stmts.length > 0) await env.DB.batch(stmts);
    const { results } = await env.DB.prepare('SELECT key, value FROM user_prefs').all<{ key: string; value: string }>();
    const out: Record<string, string> = {};
    for (const r of results) out[r.key] = r.value;
    return json(out);
  }

  if (path === '/api/progress' && request.method === 'GET') {
    const itemType = url.searchParams.get('type') || '';
    const stmt = itemType
      ? env.DB.prepare('SELECT item_id, item_type, bucket, correct_count, wrong_count, starred, last_seen_at FROM item_progress WHERE item_type = ?').bind(itemType)
      : env.DB.prepare('SELECT item_id, item_type, bucket, correct_count, wrong_count, starred, last_seen_at FROM item_progress');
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
    if (!body.item_id) return json({ error: 'invalid payload' }, 400);
    const itemType = body.item_type || 'vocab';

    const existing = await env.DB.prepare(
      'SELECT item_id, item_type, bucket, correct_count, wrong_count, starred, last_seen_at FROM item_progress WHERE item_id = ?'
    )
      .bind(body.item_id)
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
      `INSERT INTO item_progress(item_id, item_type, bucket, correct_count, wrong_count, starred, last_seen_at)
       VALUES(?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(item_id) DO UPDATE SET
         item_type=excluded.item_type,
         bucket=excluded.bucket,
         correct_count=excluded.correct_count,
         wrong_count=excluded.wrong_count,
         starred=excluded.starred,
         last_seen_at=excluded.last_seen_at`
    )
      .bind(body.item_id, itemType, bucket, correctCount, wrongCount, starred ? 1 : 0, lastSeenAt)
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

  const listFocusTopics = async () => {
    const { results } = await env.DB.prepare(
      'SELECT tag, label_en, label_zh, description_en, description_zh, pinned, priority, updated_at FROM focus_topics ORDER BY pinned DESC, priority DESC, tag ASC'
    ).all<Record<string, unknown>>();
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
    if (!t.tag || !t.tag.trim()) return json({ error: 'tag is required' }, 400);
    const now = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO focus_topics(tag, label_en, label_zh, description_en, description_zh, pinned, priority, updated_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(tag) DO UPDATE SET
         label_en=excluded.label_en,
         label_zh=excluded.label_zh,
         description_en=excluded.description_en,
         description_zh=excluded.description_zh,
         pinned=excluded.pinned,
         priority=excluded.priority,
         updated_at=excluded.updated_at`
    )
      .bind(
        t.tag,
        t.label_en || t.tag,
        t.label_zh || t.tag,
        t.description_en || '',
        t.description_zh || '',
        t.pinned ? 1 : 0,
        t.priority ?? 50,
        now
      )
      .run();
    return json({ ...t, updated_at: now });
  }
  if (path === '/api/focus-topics/pin' && request.method === 'POST') {
    const body = (await request.json()) as { tag?: string; pinned?: boolean };
    if (!body.tag) return json({ error: 'tag required' }, 400);
    await env.DB.prepare('UPDATE focus_topics SET pinned = ?, updated_at = ? WHERE tag = ?')
      .bind(body.pinned ? 1 : 0, new Date().toISOString(), body.tag)
      .run();
    return json(await listFocusTopics());
  }

  if (path === '/api/custom-items' && request.method === 'GET') {
    const { results } = await env.DB.prepare(
      'SELECT id, kind, lesson, jp, furigana, romaji, en, zh, notes, tags_json, created_at FROM custom_items ORDER BY created_at DESC'
    ).all<Record<string, unknown>>();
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
    if (!item.jp || !item.jp.trim()) return json({ error: 'jp text required' }, 400);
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
      `INSERT INTO custom_items(id, kind, lesson, jp, furigana, romaji, en, zh, notes, tags_json, created_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         kind=excluded.kind, lesson=excluded.lesson, jp=excluded.jp, furigana=excluded.furigana,
         romaji=excluded.romaji, en=excluded.en, zh=excluded.zh, notes=excluded.notes, tags_json=excluded.tags_json`
    )
      .bind(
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
    await env.DB.prepare('DELETE FROM custom_items WHERE id = ?').bind(id).run();
    return json({ deleted: true });
  }

  if (path === '/api/translations' && request.method === 'GET') {
    const { results } = await env.DB.prepare('SELECT target_key, en, zh, updated_at FROM translation_overrides').all<{
      target_key: string;
      en: string;
      zh: string;
      updated_at: string;
    }>();
    const out: Record<string, unknown> = {};
    for (const r of results) out[r.target_key] = r;
    return json(out);
  }
  if (path === '/api/translations' && request.method === 'POST') {
    const body = (await request.json()) as { target_key?: string; en?: string; zh?: string };
    if (!body.target_key || !body.target_key.trim()) return json({ error: 'target_key required' }, 400);
    const now = new Date().toISOString();
    await env.DB.prepare(
      'INSERT INTO translation_overrides(target_key, en, zh, updated_at) VALUES(?, ?, ?, ?) ON CONFLICT(target_key) DO UPDATE SET en=excluded.en, zh=excluded.zh, updated_at=excluded.updated_at'
    )
      .bind(body.target_key, body.en || '', body.zh || '', now)
      .run();
    return json({ target_key: body.target_key, en: body.en || '', zh: body.zh || '', updated_at: now });
  }

  if (path === '/api/chat' && request.method === 'POST') {
    const req = (await request.json()) as { question?: string; lang?: string };
    if (!req.question || !req.question.trim()) return json({ error: 'question is required' }, 400);
    const lang = req.lang === 'zh' ? 'zh' : 'en';

    const { slides, vocab } = await loadSyllabusAssets(env, request.url);
    const { topSlides, topVocab } = searchSyllabus(req.question, slides, vocab);

    const lessonSet = new Set<number>();
    for (const sl of topSlides) if (sl.lesson && sl.lesson > 0) lessonSet.add(sl.lesson);
    for (const v of topVocab) if (v.lesson > 0) lessonSet.add(v.lesson);
    const lessons = Array.from(lessonSet).sort((a, b) => a - b);
    const found = topSlides.length > 0 || topVocab.length > 0;

    const geminiKey = (env.GEMINI_API_KEY || '').trim();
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
          ? '你目前在 L1–L50 课堂资料中还没有学过这个语法或词汇。（如需免费 AI 讲解未学过的内容，可在 Cloudflare Pages 环境变量中配置免费的 Google AI Studio `GEMINI_API_KEY`——不绑卡 100% 免费。）'
          : "You haven't learnt this in your L1–L50 class materials yet. (To have AI Sensei teach unlearnt grammar for $0, add a free Google AI Studio `GEMINI_API_KEY` with no billing attached in Cloudflare Pages Settings → Variables.)";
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

  return json({ error: 'Not found' }, 404);
};
