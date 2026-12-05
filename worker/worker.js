/* Midnight Snack leaderboard — Cloudflare Worker (KV).
 *
 * GET  /api/scores?board=room:The%20Kitchen  (or day:YYYY-MM-DD, or ?date=)
 * POST /api/scores {board,name,stars,time,lives}
 *
 * Bind a KV namespace as SCORES. Optional env var ALLOWED_ORIGIN (comma
 * separated list, default "*"). Scores are client-reported and unauthenticated:
 * this is a small trust-the-players board, not an anti-cheat system.
 */
const MAX_BODY = 4096;
const MAX_BOARD = 50;
const POST_LIMIT = 30;
const RATE_TTL = 60;

const BOARD_RE = /^(day:\d{4}-\d{2}-\d{2}|room:[^/\\]{1,40})$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function corsOrigin(request, env) {
  const list = String(env.ALLOWED_ORIGIN || '*').split(',').map((s) => s.trim()).filter(Boolean);
  if (!list.length || list.includes('*')) return '*';
  const origin = request.headers.get('Origin') || '';
  return list.includes(origin) ? origin : list[0];
}

function json(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    },
  });
}

function boardKey(value) {
  const raw = String(value || '');
  if (BOARD_RE.test(raw)) return raw;
  if (DATE_RE.test(raw)) return `day:${raw}`;
  return null;
}

function cleanName(value) {
  const text = String(value || '').replace(/[^\p{L}\p{N} .'-]/gu, '').slice(0, 16).trim();
  return text || 'anon';
}

function rank(entries) {
  return entries
    .slice()
    .sort((a, b) => (b.stars - a.stars) || (a.time - b.time))
    .slice(0, 10);
}

async function rateOk(env, ip) {
  const key = `rate:${ip}`;
  const used = Number(await env.SCORES.get(key)) || 0;
  if (used >= POST_LIMIT) return false;
  await env.SCORES.put(key, String(used + 1), { expirationTtl: RATE_TTL });
  return true;
}

export default {
  async fetch(request, env) {
    const origin = corsOrigin(request, env);
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '86400',
          Vary: 'Origin',
        },
      });
    }

    const url = new URL(request.url);
    if (url.pathname !== '/api/scores') return json({ error: 'not found' }, 404, origin);

    if (request.method === 'GET') {
      const key = boardKey(url.searchParams.get('board') || url.searchParams.get('date'));
      if (!key) return json({ error: 'board must be day:YYYY-MM-DD or room:<name>' }, 400, origin);
      const entries = JSON.parse((await env.SCORES.get(`board:${key}`)) || '[]');
      return json({ board: key, entries: rank(entries) }, 200, origin);
    }

    if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405, origin);

    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    if (!(await rateOk(env, ip))) return json({ error: 'too many submissions, wait a minute' }, 429, origin);

    const text = await request.text();
    if (!text || text.length > MAX_BODY) return json({ error: 'body must be 1..4096 bytes' }, 413, origin);
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      return json({ error: 'invalid json' }, 400, origin);
    }
    if (!payload || typeof payload !== 'object') return json({ error: 'invalid payload' }, 400, origin);

    const key = boardKey(payload.board || payload.date);
    if (!key) return json({ error: 'board must be day:YYYY-MM-DD or room:<name>' }, 400, origin);

    const stars = Number(payload.stars);
    const time = Number(payload.time);
    const lives = Number(payload.lives ?? 0);
    if (!Number.isFinite(stars) || !Number.isFinite(time) || !Number.isFinite(lives)) {
      return json({ error: 'stars, time and lives must be numbers' }, 400, origin);
    }
    if (stars < 0 || stars > 18 || lives < 0 || lives > 9 || time < 0 || time > 3600) {
      return json({ error: 'values out of range' }, 400, origin);
    }

    const entry = {
      name: cleanName(payload.name),
      stars: Math.round(stars),
      time: Math.round(time * 100) / 100,
      lives: Math.round(lives),
      at: Math.floor(Date.now() / 1000),
    };
    const listKey = `board:${key}`;
    const list = JSON.parse((await env.SCORES.get(listKey)) || '[]');
    list.push(entry);
    const kept = list
      .sort((a, b) => (b.stars - a.stars) || (a.time - b.time))
      .slice(0, MAX_BOARD);
    await env.SCORES.put(listKey, JSON.stringify(kept));
    return json({ board: key, entries: rank(kept) }, 200, origin);
  },
};
