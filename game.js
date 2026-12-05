'use strict';

/* Midnight Snack — a cat burglar's night.
   Steal five treats, knock glass, books or a plant to distract the human,
   hide under the furniture, escape through the cat flap. One canvas, no assets. */

const W = 960, H = 600;
const ROOM = { l: 36, r: 924, t: 104, b: 566 };
const TAU = Math.PI * 2;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// ---------------------------------------------------------------- utilities
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const angleDiff = (a, b) => Math.abs(((a - b + Math.PI * 3) % TAU) - Math.PI);
const pointInRect = (x, y, r) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h;

function roundRect(x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function segRect(x1, y1, x2, y2, r) {
  let t0 = 0, t1 = 1;
  const dx = x2 - x1, dy = y2 - y1;
  const p = [-dx, dx, -dy, dy];
  const q = [x1 - r.x, r.x + r.w - x1, y1 - r.y, r.y + r.h - y1];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return false; continue; }
    const t = q[i] / p[i];
    if (p[i] < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
    else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return true;
}

function text(str, x, y, size, color, align = 'left', weight = 600) {
  ctx.font = `${weight} ${size}px ui-rounded, "Segoe UI", system-ui, sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp((n >> 16) + amt, 0, 255);
  const g = clamp(((n >> 8) & 255) + amt, 0, 255);
  const b = clamp((n & 255) + amt, 0, 255);
  return `rgb(${r},${g},${b})`;
}

// ------------------------------------------------------------------- storage
function loadStore(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveStore(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
}

// ---------------------------------------------------------------- leaderboard
const API_BASE = String(window.MS_API_BASE || '').replace(/\/+$/, '');

function sameOriginApi() {
  if (!API_BASE) return true;
  const h = location.hostname;
  return h === 'localhost' || h === '127.0.0.1' || h === '::1'
    || /^10\./.test(h) || /^192\.168\./.test(h)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(h);
}

function apiUrl(path) {
  return sameOriginApi() ? path.replace(/^\//, '') : API_BASE + path;
}

function apiEnabled() {
  if (location.protocol === 'file:') return false;
  if (typeof window.MS_API_LOCAL === 'boolean') return window.MS_API_LOCAL;
  return sameOriginApi() ? true : !!API_BASE;
}

const boardState = { key: '', title: '', max: 18, entries: [], remote: false, loading: false };

function boardKeyDaily(date) { return `day:${date}`; }
function boardKeyRoom(name) { return `room:${name}`; }

function playerName() {
  const n = String(loadStore('ms-name', 'you')).trim().slice(0, 16);
  return n || 'you';
}

function askName() {
  const next = window.prompt('Name for the leaderboard', playerName());
  if (next === null) return;
  const clean = String(next).replace(/[^\w .'-]/g, '').trim().slice(0, 16);
  if (clean) saveStore('ms-name', clean);
}

function scoreCompare(a, b) {
  return (b.stars - a.stars) || (a.time - b.time);
}

function allLocalBoards() {
  return loadStore('ms-boards', {});
}

function localBoard(key) {
  const all = allLocalBoards();
  return Array.isArray(all[key]) ? all[key] : [];
}

function saveLocalScore(key, entry) {
  const all = allLocalBoards();
  const day = Array.isArray(all[key]) ? all[key] : [];
  day.push(entry);
  all[key] = day.sort(scoreCompare).slice(0, 20);
  saveStore('ms-boards', all);
}

function migrateBoards() {
  const legacy = loadStore('ms-board', null);
  if (!legacy || typeof legacy !== 'object') return;
  const all = allLocalBoards();
  for (const date of Object.keys(legacy)) {
    const key = boardKeyDaily(date);
    if (!all[key]) all[key] = legacy[date];
  }
  saveStore('ms-boards', all);
}
migrateBoards();

function mergeBoards(local, remote) {
  const seen = new Map();
  for (const e of [...local, ...remote]) {
    if (!e || typeof e !== 'object') continue;
    const key = `${e.name}|${e.stars}|${Math.round(Number(e.time) * 10)}`;
    if (!seen.has(key)) seen.set(key, e);
  }
  return [...seen.values()].sort(scoreCompare).slice(0, 10);
}

async function loadBoard(key, title, max) {
  boardState.key = key;
  boardState.title = title;
  boardState.max = max;
  boardState.loading = true;
  boardState.remote = false;
  boardState.seq = (boardState.seq || 0) + 1;
  const seq = boardState.seq;
  boardState.entries = localBoard(key);
  if (!apiEnabled()) {
    boardState.remote = false;
    boardState.loading = false;
    return;
  }
  try {
    const res = await fetch(apiUrl(`/api/scores?board=${encodeURIComponent(key)}`), { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (seq !== boardState.seq) return;
    boardState.entries = mergeBoards(localBoard(key), data.entries || []);
    boardState.remote = true;
  } catch {
    if (seq !== boardState.seq) return;
    boardState.remote = false;
  } finally {
    if (seq === boardState.seq) boardState.loading = false;
  }
}

async function submitScore(key, stars, time, lives) {
  const entry = { name: playerName(), stars, time: +time.toFixed(2), lives };
  saveLocalScore(key, entry);
  if (!apiEnabled()) {
    boardState.key = key;
    boardState.entries = mergeBoards(localBoard(key), []);
    return;
  }
  try {
    const res = await fetch(apiUrl('/api/scores'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ board: key, ...entry }),
    });
    if (res.ok) {
      const data = await res.json();
      boardState.key = key;
      boardState.entries = mergeBoards(localBoard(key), data.entries || []);
      boardState.remote = true;
    }
  } catch { /* local board only */ }
  if (boardState.key !== key) {
    boardState.key = key;
    boardState.entries = mergeBoards(localBoard(key), []);
  }
}

function submitDaily() {
  const total = game.levelStars.reduce((a, b) => a + b.stars, 0);
  submitScore(boardKeyDaily(game.dailyDate), total, game.time, game.lives);
}

function submitRoom(L, stars, time) {
  submitScore(boardKeyRoom(L.name), stars, time, game.lives);
}

// ------------------------------------------------------------------- audio
let audio = null;
let muted = loadStore('ms-muted', false);
let ambience = null;

function ensureAudio() {
  if (!audio) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audio = new AC();
  }
  if (audio && audio.state === 'suspended') audio.resume();
  startAmbience();
}

function startAmbience() {
  if (!audio || ambience) return;
  const len = Math.floor(audio.sampleRate * 2);
  const buf = audio.createBuffer(1, len, audio.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    data[i] = last * 3;
  }
  const src = audio.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const lp = audio.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 180;
  const gain = audio.createGain();
  gain.gain.value = muted ? 0 : 0.012;
  src.connect(lp).connect(gain).connect(audio.destination);
  src.start();
  ambience = { gain };
}

function setMuted(next) {
  muted = next;
  saveStore('ms-muted', muted);
  if (ambience) ambience.gain.gain.value = muted ? 0 : 0.012;
}

function tone(freq, to, dur, type, vol, delay = 0) {
  if (!audio || muted) return;
  const t0 = audio.currentTime + delay;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, to), t0 + dur);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(audio.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

const sfx = {
  meow() { tone(520, 780, 0.12, 'sawtooth', 0.05); tone(780, 420, 0.16, 'triangle', 0.06, 0.1); },
  chime() { tone(880, 880, 0.09, 'sine', 0.09); tone(1320, 1320, 0.14, 'sine', 0.07, 0.07); },
  alert() { tone(300, 340, 0.08, 'square', 0.03); },
  caught() { tone(180, 70, 0.35, 'sawtooth', 0.1); },
  knock() { tone(220, 120, 0.1, 'triangle', 0.08); tone(90, 60, 0.18, 'sine', 0.09, 0.02); },
  glass() { tone(1500, 1900, 0.07, 'triangle', 0.05); tone(900, 260, 0.22, 'sine', 0.05, 0.03); },
  books() { tone(170, 90, 0.12, 'square', 0.05); tone(120, 70, 0.16, 'triangle', 0.05, 0.06); },
  plant() { tone(420, 210, 0.16, 'triangle', 0.04); tone(260, 180, 0.2, 'sine', 0.03, 0.05); },
  chase() { tone(440, 660, 0.1, 'square', 0.05); tone(660, 880, 0.12, 'square', 0.05, 0.11); },
  bark() { tone(190, 120, 0.16, 'square', 0.09); tone(150, 80, 0.2, 'square', 0.08, 0.14); tone(170, 100, 0.14, 'square', 0.06, 0.3); },
  step(vol) { tone(70 + Math.random() * 30, 55, 0.035, 'triangle', vol); },
  splash() { tone(700, 300, 0.12, 'triangle', 0.05); tone(400, 200, 0.16, 'sine', 0.04, 0.03); },
  creak() { tone(180, 120, 0.22, 'sawtooth', 0.035); },
  win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, f, 0.16, 'sine', 0.08, i * 0.11)); },
};

// ------------------------------------------------------------------ levels
const LEVELS = window.LEVELS;

// ------------------------------------------------------------------- state
const cat = {
  x: 0, y: 0, vx: 0, vy: 0, face: 1, sneak: false,
  pounce: 0, pounceCd: 0, step: 0, stretch: 0, squash: 0, stepPhase: 0,
  z: 0, vz: 0, grounded: true,
};

const human = {
  x: 0, y: 0, dir: 0, baseDir: 0, state: 'patrol', wp: 0,
  wait: 0, target: null, look: 0, alert: 0, sweep: 0,
  lastSeen: null, chaseTimer: 0, searchTimer: 0, listenTimer: 0,
};

const game = {
  mode: 'title', level: 0, lives: 9, treats: 0, time: 0,
  flash: 0, clearTimer: 0, invuln: 0, shake: 0, hint: 0,
  objects: [], treatList: [], particles: [], caughtText: 0, mess: null,
  dog: null, hintText: '',
  reduceMotion: loadStore('ms-reduce', false),
  best: loadStore('ms-best', {}),
  levelStart: 0, levelCaught: false, stars: 0, levelStars: [],
  modifier: 'standard', noKnock: false, noLeap: false, noHide: false, swift: false, noiseCd: 0,
  daily: false, dailyDate: '',
};

const MODS = [
  { id: 'standard', label: 'Standard' },
  { id: 'noknock', label: 'No knock' },
  { id: 'noleap', label: 'No leap' },
  { id: 'nohide', label: 'No hiding' },
  { id: 'swift', label: 'Swift human' },
  { id: 'onelife', label: 'One life' },
];

function cycleModifier() {
  const i = MODS.findIndex((m) => m.id === game.modifier);
  game.modifier = MODS[(i + 1) % MODS.length].id;
}

function modifierLabel() {
  return MODS.find((m) => m.id === game.modifier).label;
}

const keys = new Set();
const pressed = new Set();

// ------------------------------------------------------------------- controls
const DEFAULT_BINDS = {
  left: ['ArrowLeft', 'a'], right: ['ArrowRight', 'd'],
  up: ['ArrowUp', 'w'], down: ['ArrowDown', 's'],
  sneak: ['Shift'], leap: [' '], knock: ['e'],
};
const REBIND_ACTIONS = [
  ['left', 'Move left'], ['right', 'Move right'], ['up', 'Move up'], ['down', 'Move down'],
  ['sneak', 'Sneak'], ['leap', 'Leap'], ['knock', 'Knock'],
];
const RESERVED = new Set(['Escape', 'Enter']);

function normKey(k) {
  if (k === 'Spacebar') return ' ';
  return k.length === 1 ? k.toLowerCase() : k;
}

function defaultBinds() {
  const out = {};
  for (const a of Object.keys(DEFAULT_BINDS)) out[a] = DEFAULT_BINDS[a].slice();
  return out;
}

function loadBinds() {
  const stored = loadStore('ms-keys', {});
  const out = {};
  for (const a of Object.keys(DEFAULT_BINDS)) {
    out[a] = Array.isArray(stored[a]) && stored[a].length ? stored[a].map(normKey) : DEFAULT_BINDS[a].slice();
  }
  return out;
}

let bindings = loadBinds();

function keyLabel(k) {
  if (k === ' ') return 'Space';
  if (k.length === 1) return k.toUpperCase();
  return k.replace('Arrow', '');
}

function isBound(k) {
  return Object.values(bindings).some((list) => list.includes(k));
}

function keyHeld(action) { return bindings[action].some((k) => keys.has(k)); }
function keyPressed(action) { return bindings[action].some((k) => pressed.has(k)); }

const touch = { x: 0, y: 0, sneak: false, leapEdge: false, knockEdge: false };

const pad = {
  connected: false, left: false, right: false, up: false, down: false, sneak: false,
  leapEdge: false, knockEdge: false, startEdge: false, prev: [],
};

function pollGamepad() {
  let pads = [];
  try { pads = navigator.getGamepads ? navigator.getGamepads() : []; } catch { pads = []; }
  const gp = pads && Array.from(pads).find((g) => g && g.connected);
  pad.connected = !!gp;
  pad.leapEdge = false;
  pad.knockEdge = false;
  pad.startEdge = false;
  if (!gp) {
    pad.left = pad.right = pad.up = pad.down = pad.sneak = false;
    pad.prev = [];
    return;
  }
  const dz = 0.3;
  const ax = gp.axes[0] || 0;
  const ay = gp.axes[1] || 0;
  const btn = (i) => !!gp.buttons[i] && gp.buttons[i].pressed;
  pad.left = ax < -dz || btn(14);
  pad.right = ax > dz || btn(15);
  pad.up = ay < -dz || btn(12);
  pad.down = ay > dz || btn(13);
  pad.sneak = btn(2) || btn(6);
  pad.leapEdge = btn(0) && !pad.prev[0];
  pad.knockEdge = btn(1) && !pad.prev[1];
  pad.startEdge = btn(9) && !pad.prev[9];
  pad.prev = gp.buttons.map((b) => b.pressed);
}

function isHeld(action) {
  return keyHeld(action) || pad[action] === true;
}

function wasPressed(action) {
  if (keyPressed(action)) return true;
  if (action === 'leap') {
    if (pad.leapEdge) { pad.leapEdge = false; return true; }
    if (touch.leapEdge) { touch.leapEdge = false; return true; }
  }
  if (action === 'knock') {
    if (pad.knockEdge) { pad.knockEdge = false; return true; }
    if (touch.knockEdge) { touch.knockEdge = false; return true; }
  }
  return false;
}

// ------------------------------------------------------------------- input
const PREVENT = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Spacebar'];

window.addEventListener('keydown', (e) => {
  const k = normKey(e.key);
  if (isBound(k) || PREVENT.includes(e.key)) e.preventDefault();

  if (game.mode === 'rebind') {
    if (k === 'Escape') { game.mode = 'paused'; return; }
    if (k === 'Backspace') {
      bindings = defaultBinds();
      saveStore('ms-keys', bindings);
      return;
    }
    if (RESERVED.has(k)) return;
    const [action] = REBIND_ACTIONS[game.rebindIndex];
    bindings[action] = [k];
    saveStore('ms-keys', bindings);
    game.rebindIndex += 1;
    if (game.rebindIndex >= REBIND_ACTIONS.length) {
      game.rebindIndex = 0;
      game.mode = 'paused';
    }
    return;
  }

  if (e.key === 'f' || e.key === 'F') toggleFullscreen();

  if (game.mode === 'editor' && window.__editor) {
    window.__editor.key(e);
    return;
  }

  if (!e.repeat) pressed.add(k);
  keys.add(k);
  ensureAudio();
  if (k === 'm') setMuted(!muted);
  if (k === 'v') {
    game.reduceMotion = !game.reduceMotion;
    saveStore('ms-reduce', game.reduceMotion);
  }
  if (e.key === 'Enter') advance();
  if (game.mode === 'title' && e.key >= '1' && e.key <= String(LEVELS.length)) {
    startRun(Number(e.key) - 1);
  }
  if (game.mode === 'title' && k === 'c') cycleModifier();
  if (game.mode === 'title' && k === 'd') startRun(0, true);
  if (game.mode === 'title' && k === 'l') {
    game.boardReturn = 'title';
    game.mode = 'board';
    loadBoard(boardKeyDaily(todayKey()), 'Daily board', LEVELS.length * 3);
    return;
  }
  if (game.mode === 'title' && k === 'b') {
    const room = (game.lastRoom && game.lastRoom.name) || LEVELS[0].name;
    game.boardReturn = 'title';
    game.mode = 'board';
    loadBoard(boardKeyRoom(room), `Room — ${room}`, 3);
    return;
  }
  if (game.mode === 'playing' && k === 'l' && game.clearTimer > 0) {
    const room = game.lastRoom ? game.lastRoom.name : LEVELS[game.level].name;
    game.boardReturn = 'playing';
    game.mode = 'board';
    loadBoard(boardKeyRoom(room), `Room — ${room}`, 3);
    return;
  }
  if (game.mode === 'title' && k === 'n') askName();
  if (game.mode === 'title' && k === 'e') {
    game.playtest = false;
    game.mode = 'editor';
    if (window.__editor) window.__editor.open();
  }
  if (game.mode === 'board' && (k === 'l' || k === 'Escape')) {
    game.mode = game.boardReturn || 'title';
    return;
  }
  if (game.mode === 'board' && k === 'n') askName();
  if (game.mode === 'board' && k === 'd') {
    loadBoard(boardKeyDaily(todayKey()), 'Daily board', LEVELS.length * 3);
  }
  if (game.mode === 'board' && (k === '[' || k === ']') && boardState.key.startsWith('room:')) {
    const name = boardState.key.slice(5);
    const i = Math.max(0, LEVELS.findIndex((L) => L.name === name));
    const next = (i + (k === ']' ? 1 : -1) + LEVELS.length) % LEVELS.length;
    loadBoard(boardKeyRoom(LEVELS[next].name), `Room — ${LEVELS[next].name}`, 3);
  }
  if (game.mode === 'win' && k === 'l') {
    game.boardReturn = 'win';
    game.mode = 'board';
    loadBoard(boardKeyDaily(game.daily ? game.dailyDate : todayKey()), 'Daily board', LEVELS.length * 3);
    return;
  }
  if (e.key === 'Escape') {
    if (game.mode === 'win' || game.mode === 'gameover') game.mode = 'title';
    else togglePause();
  }
  if (game.playtest && k === 'b' && (game.mode === 'playing' || game.mode === 'paused' || game.mode === 'win' || game.mode === 'gameover')) {
    game.playtest = false;
    game.mode = 'editor';
  }
  if (k === 'k' && game.mode === 'paused') {
    game.mode = 'rebind';
    game.rebindIndex = 0;
  }
  if (k === 'r' && (game.mode === 'playing' || game.mode === 'paused')) {
    loadLevel(game.level);
    game.mode = 'playing';
  }
});
window.addEventListener('keyup', (e) => keys.delete(normKey(e.key)));
canvas.addEventListener('pointerdown', () => { ensureAudio(); advance(); });

function togglePause() {
  if (game.mode === 'playing') game.mode = 'paused';
  else if (game.mode === 'paused') game.mode = 'playing';
}

function fullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}

function requestFullscreen() {
  if (fullscreenElement()) return Promise.resolve();
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!req) {
    game.fsHint = 4;
    return Promise.resolve();
  }
  let result;
  try { result = req.call(el, { navigationUI: 'hide' }); } catch { return Promise.resolve(); }
  return Promise.resolve(result).then(() => {
    try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); } catch { /* unsupported */ }
  }).catch(() => { /* a rejected request is not the same as no support */ });
}

function exitFullscreen() {
  const exit = document.exitFullscreen || document.webkitExitFullscreen;
  if (exit) {
    try { exit.call(document); } catch { /* ignore */ }
  }
  try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch { /* ignore */ }
}

function toggleFullscreen() {
  if (fullscreenElement()) exitFullscreen();
  else requestFullscreen();
}

function noteFullscreenHint(dt) {
  game.fsHint = Math.max(0, (game.fsHint || 0) - dt);
}

function advance() {
  ensureAudio();
  if (game.mode === 'title') startRun();
  else if (game.mode === 'paused') game.mode = 'playing';
  else if (game.mode === 'gameover' || game.mode === 'win') startRun(0, game.daily);
}

// -------------------------------------------------------------------- run
let runRand = Math.random;

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function hashText(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function recordDaily() {
  const key = todayKey();
  const total = game.levelStars.reduce((a, b) => a + b.stars, 0);
  const prev = loadStore('ms-daily', null);
  if (!prev || prev.date !== key || total > prev.stars || (total === prev.stars && game.time < prev.time)) {
    saveStore('ms-daily', { date: key, stars: total, time: game.time, lives: game.lives });
  }
}

function startRun(index = 0, daily = false) {
  game.playtest = false;
  game.daily = daily;
  if (daily) {
    game.modifier = 'standard';
    game.dailyDate = todayKey();
    runRand = mulberry32(hashText(game.dailyDate));
  } else {
    runRand = Math.random;
    game.dailyDate = '';
  }
  game.noKnock = game.modifier === 'noknock';
  game.noLeap = game.modifier === 'noleap';
  game.noHide = game.modifier === 'nohide';
  game.swift = game.modifier === 'swift';
  game.lives = game.modifier === 'onelife' ? 1 : 9;
  game.time = 0;
  game.levelStars = [];
  loadLevel(index);
  game.mode = 'playing';
}

function pickTreats(L) {
  const ok = (t) => !L.furniture.some((f) => pointInRect(t.x, t.y, f))
    && dist(t.x, t.y, L.start.x, L.start.y) > 50
    && dist(t.x, t.y, 900, 540) > 70
    && (!L.dog || dist(t.x, t.y, L.dog.x, L.dog.y) > 70);
  const pool = L.treatSpots.filter(ok);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(runRand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, 5);
}

function loadLevel(index) {
  game.level = index;
  const L = LEVELS[index];
  game.nav = buildNav(L);
  game.treats = 0;
  const spots = pickTreats(L);
  if (!spots.length) {
    spots.push(cellCenter(game.nav, nearestFreeCell(game.nav, L.start.x + 40, L.start.y)));
  }
  game.treatList = spots.map((t) => ({ x: t.x, y: t.y, got: false, pulse: Math.random() * TAU }));
  game.objects = L.objects.map((o) => ({ x: o.x, y: o.y, type: o.type, knocked: false, fall: 0 }));
  game.mess = null;
  game.particles = [];
  game.flash = 0;
  game.invuln = 0;
  game.clearTimer = 0;
  game.caughtText = 0;
  game.levelStart = game.time;
  game.levelCaught = false;
  game.stars = 0;
  cat.x = L.start.x; cat.y = L.start.y;
  cat.vx = cat.vy = 0; cat.pounce = 0; cat.pounceCd = 0; cat.face = 1;
  cat.z = 0; cat.vz = 0; cat.grounded = true; cat.squash = 0; cat.stepPhase = 0;
  human.x = L.patrol[0].x; human.y = L.patrol[0].y;
  human.dir = human.baseDir = Math.atan2(L.patrol[1].y - human.y, L.patrol[1].x - human.x);
  human.state = 'patrol'; human.wp = 1; human.wait = 0; human.target = null;
  human.alert = 0; human.look = 0; human.sweep = 0; human.lookFor = 2.2;
  human.lastSeen = null; human.chaseTimer = 0; human.searchTimer = 0; human.listenTimer = 0;
  human.hear = 0; human.shout = 0; human.path = null; human.pathTarget = null; human.repath = 0;
  human.searchSpots = []; human.searchIdx = 0; human.suspect = null;
  game.dog = L.dog ? { x: L.dog.x, y: L.dog.y, home: { x: L.dog.x, y: L.dog.y }, kind: L.dog.kind || 'dog', face: -1, state: 'sleep', timer: 0, noise: 0, bark: 0, target: null, barkCd: 0 } : null;
  game.noiseCd = 0;
  game.hint = index === 0 ? 9 : index === 1 ? 7 : 0;
  game.hintText = index === 0
    ? `${keyLabel(bindings.left[0])}/${keyLabel(bindings.right[0])} move · ${keyLabel(bindings.sneak[0])} sneak · ${keyLabel(bindings.leap[0])} leap · ${keyLabel(bindings.knock[0])} knock — K in pause rebinds`
    : index === 1
      ? 'The dog hears running, landing and knocking — hold Shift to sneak past him'
      : '';
  game.invuln = 1.2;
}

// ------------------------------------------------------------------- update
function update(dt) {
  if (game.mode !== 'playing') {
    touch.x = 0;
    touch.y = 0;
    touch.leapEdge = false;
    touch.knockEdge = false;
    return;
  }
  game.time += dt;
  game.hint = Math.max(0, game.hint - dt);
  game.noiseCd = Math.max(0, game.noiseCd - dt);
  game.flash = Math.max(0, game.flash - dt);
  game.invuln = Math.max(0, game.invuln - dt);
  game.shake = Math.max(0, game.shake - dt * 3);
  game.caughtText = Math.max(0, game.caughtText - dt);

  updateCat(dt);
  updateDog(dt);
  updateHuman(dt);
  updateDetection(dt);
  updatePickups(dt);
  updateParticles(dt);
  for (const o of game.objects) if (o.knocked) o.fall = Math.min(1, o.fall + dt * 4);
  if (game.mess) {
    game.mess.t -= dt;
    if (game.mess.t <= 0) game.mess = null;
  }

  if (game.clearTimer > 0) {
    game.clearTimer -= dt;
    if (game.clearTimer <= 0) {
      if (game.level < LEVELS.length - 1) { loadLevel(game.level + 1); game.mode = 'playing'; }
      else { game.mode = 'win'; sfx.win(); if (game.daily) { recordDaily(); submitDaily(); } }
    }
  }
}

function approach(v, target, maxDelta) {
  if (v < target) return Math.min(v + maxDelta, target);
  return Math.max(v - maxDelta, target);
}

function updateCat(dt) {
  cat.pounceCd = Math.max(0, cat.pounceCd - dt);
  cat.pounce = Math.max(0, cat.pounce - dt);

  let ix = 0, iy = 0;
  if (isHeld('left')) ix -= 1;
  if (isHeld('right')) ix += 1;
  if (isHeld('up')) iy -= 1;
  if (isHeld('down')) iy += 1;
  ix += touch.x;
  iy += touch.y;
  cat.sneak = isHeld('sneak') || touch.sneak;

  if (ix || iy) {
    const len = Math.hypot(ix, iy);
    if (len > 1) { ix /= len; iy /= len; }
    if (Math.abs(ix) > 0.2) cat.face = Math.sign(ix);
  }

  if (wasPressed('leap') && !game.noLeap && cat.pounceCd <= 0 && cat.grounded) {
    cat.vz = 560;
    cat.grounded = false;
    if (ix || iy) {
      const ang = Math.atan2(iy, ix);
      cat.vx = Math.cos(ang) * 200;
      cat.vy = Math.sin(ang) * 200;
      cat.pounce = 0.16;
      cat.stretch = 1;
    } else {
      cat.vx *= 0.3;
      cat.vy *= 0.3;
    }
    cat.pounceCd = 0.85;
    sfx.meow();
    hearNoise(cat.x, cat.y, 22, 180);
    dust(cat.x, cat.y + 8, 8);
  }

  if (cat.pounce > 0) {
    cat.vx *= 0.99;
    cat.vy *= 0.99;
  } else if (!cat.grounded) {
    cat.vx = approach(cat.vx, ix * 195, 900 * dt);
    cat.vy = approach(cat.vy, iy * 195, 900 * dt);
  } else {
    const inMess = game.mess && dist(cat.x, cat.y, game.mess.x, game.mess.y) < game.mess.r;
    const speed = (cat.sneak ? 108 : 212) * (inMess ? 0.55 : 1);
    const accel = cat.sneak ? 900 : 1500;
    cat.vx = approach(cat.vx, ix * speed, accel * dt);
    cat.vy = approach(cat.vy, iy * speed, accel * dt);
  }

  moveCat(dt);
  updateVertical(dt);

  const speedNow = Math.hypot(cat.vx, cat.vy);
  if (cat.grounded && speedNow > 20) {
    cat.stepPhase += speedNow * dt;
    const stride = cat.sneak ? 44 : 30;
    if (cat.stepPhase >= stride) {
      cat.stepPhase = 0;
      sfx.step(cat.sneak ? 0.012 : 0.028);
    }
  }
  const L = LEVELS[game.level];
  if (cat.grounded && !cat.sneak && speedNow > 150 && game.noiseCd <= 0 && human.state !== 'chase') {
    const hz = L.noisy.find((n) => pointInRect(cat.x, cat.y, n));
    if (hz) {
      game.noiseCd = 1.2;
      if (hz.type === 'wet') sfx.splash(); else sfx.creak();
      human.state = 'investigate';
      human.target = { x: cat.x, y: cat.y };
      human.look = 0;
      human.lookFor = 2.5;
      human.sweep = 0;
      human.alert = Math.min(human.alert, 50);
      burst(cat.x, cat.y + 6, hz.type === 'wet' ? '#8ecfe0' : '#d8b070', 6);
    }
  }

  cat.step += speedNow * dt * 0.02;
  cat.stretch = Math.max(0, cat.stretch - dt * 3.4);
  cat.squash = Math.max(0, cat.squash - dt * 4);
}

function moveCat(dt) {
  const solids = LEVELS[game.level].furniture;
  const halfW = 13, halfH = 10;
  const rising = cat.vz > 0;
  const apex = cat.z + (cat.vz * cat.vz) / 3000;

  cat.x += cat.vx * dt;
  for (const f of solids) {
    if (cat.z >= f.elev - 6) continue;
    if (rising && apex >= f.elev - 4) continue;
    if (cat.x + halfW > f.x && cat.x - halfW < f.x + f.w && cat.y + halfH > f.y && cat.y - halfH < f.y + f.h) {
      if (cat.vx > 0) cat.x = f.x - halfW;
      else if (cat.vx < 0) cat.x = f.x + f.w + halfW;
      cat.vx = 0;
    }
  }

  cat.y += cat.vy * dt;
  for (const f of solids) {
    if (cat.z >= f.elev - 6) continue;
    if (rising && apex >= f.elev - 4) continue;
    if (cat.x + halfW > f.x && cat.x - halfW < f.x + f.w && cat.y + halfH > f.y && cat.y - halfH < f.y + f.h) {
      if (cat.vy > 0) cat.y = f.y - halfH;
      else if (cat.vy < 0) cat.y = f.y + f.h + halfH;
      cat.vy = 0;
    }
  }

  cat.x = clamp(cat.x, ROOM.l + halfW, ROOM.r - halfW);
  cat.y = clamp(cat.y, ROOM.t + halfH, ROOM.b - halfH);
}

function supportAt(x, y) {
  let s = 0;
  for (const f of LEVELS[game.level].furniture) {
    if (pointInRect(x, y, f) && f.elev > s) s = f.elev;
  }
  return s;
}

function updateVertical(dt) {
  const support = supportAt(cat.x, cat.y);
  if (cat.grounded && cat.z > support + 0.5) cat.grounded = false;

  if (cat.grounded) {
    cat.z = support;
    cat.vz = 0;
    return;
  }

  const prevZ = cat.z;
  cat.vz -= 1500 * dt;
  cat.z += cat.vz * dt;

  if (cat.z <= support && cat.vz <= 0 && prevZ >= support - 2) {
    const impact = -cat.vz;
    cat.z = support;
    cat.vz = 0;
    cat.grounded = true;
    if (support > 0) dust(cat.x, cat.y + 8, 5);
    cat.squash = clamp(impact / 900, 0.2, 1);
    if (impact > 260) hearNoise(cat.x, cat.y, 32, 190);
    if (impact > 320 && dist(human.x, human.y, cat.x, cat.y) < 190 && human.state !== 'chase') {
      human.state = 'investigate';
      human.target = { x: cat.x, y: cat.y };
      human.look = 0;
      human.lookFor = 1.8;
      human.sweep = 0;
      human.alert = Math.min(human.alert, 50);
      human.path = null;
    }
  }
  if (cat.z < 0) {
    cat.z = 0;
    cat.vz = 0;
    cat.grounded = true;
  }
}

function hearNoise(x, y, amount, radius) {
  const d = game.dog;
  if (!d || d.state !== 'sleep') return;
  if (dist(x, y, d.x, d.y) <= radius) d.noise = Math.min(100, d.noise + amount);
}

function startleDog(x, y, radius) {
  const d = game.dog;
  if (!d || d.state !== 'sleep') return;
  if (dist(x, y, d.x, d.y) <= radius) {
    d.target = { x, y };
    bark();
  }
}

function wakeDog(target, pullHuman) {
  const d = game.dog;
  if (!d) return;
  if (d.state === 'sleep') {
    d.state = 'awake';
    d.timer = 6;
    d.noise = 0;
    d.bark = 1.2;
    d.barkCd = 1.2;
    sfx.bark();
  }
  d.target = target || d.target;
  if (pullHuman) {
    human.state = 'investigate';
    human.target = { x: d.x, y: d.y };
    human.look = 0;
    human.lookFor = 3;
    human.sweep = 0;
    human.alert = Math.min(human.alert, 45);
    human.path = null;
  }
}

function moveDogToward(d, tx, ty, speed, dt) {
  const dd = dist(d.x, d.y, tx, ty);
  if (dd < 2) return;
  const ang = Math.atan2(ty - d.y, tx - d.x);
  const step = Math.min(speed * dt, dd);
  d.x += Math.cos(ang) * step;
  d.y += Math.sin(ang) * step;
  d.x = clamp(d.x, ROOM.l + 16, ROOM.r - 16);
  d.y = clamp(d.y, ROOM.t + 16, ROOM.b - 16);
  if (Math.abs(Math.cos(ang)) > 0.1) d.face = Math.cos(ang) > 0 ? 1 : -1;
}

function updateDog(dt) {
  const d = game.dog;
  if (!d) return;
  d.bark = Math.max(0, d.bark - dt);
  d.barkCd = Math.max(0, d.barkCd - dt);

  if (d.state === 'awake') {
    d.timer -= dt;
    if (d.timer <= 0) {
      if (dist(d.x, d.y, d.home.x, d.home.y) > 10) moveDogToward(d, d.home.x, d.home.y, 70, dt);
      else { d.state = 'sleep'; d.noise = 0; d.target = null; }
    } else if (d.target) {
      if (dist(d.x, d.y, d.target.x, d.target.y) > 36) moveDogToward(d, d.target.x, d.target.y, 95, dt);
      if (dist(cat.x, cat.y, d.x, d.y) < 48 && d.barkCd <= 0 && !isHidden(LEVELS[game.level])) {
        d.barkCd = 2.5;
        d.target = { x: cat.x, y: cat.y };
        bark();
      }
    }
    return;
  }

  const near = dist(cat.x, cat.y, d.x, d.y);
  if (near < 34) d.noise += dt * 170;
  if (cat.grounded && !cat.sneak && Math.hypot(cat.vx, cat.vy) > 150 && near < 220) {
    d.noise += dt * 105;
    d.target = { x: cat.x, y: cat.y };
  }

  d.noise = Math.max(0, d.noise - dt * 18);
  if (d.noise >= 100) bark();
}

function bark() {
  const d = game.dog;
  if (!d) return;
  game.shake = Math.max(game.shake, 0.6);
  wakeDog(d.target || { x: d.x, y: d.y }, true);
}


// --------------------------------------------------------------------- nav
function buildNav(L) {
  const cell = 24;
  const cols = Math.ceil((ROOM.r - ROOM.l) / cell);
  const rows = Math.ceil((ROOM.b - ROOM.t) / cell);
  const blocked = new Uint8Array(cols * rows);
  const pad = 14;
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const x = ROOM.l + cx * cell + cell / 2;
      const y = ROOM.t + cy * cell + cell / 2;
      let bad = x < ROOM.l + pad || x > ROOM.r - pad || y < ROOM.t + pad || y > ROOM.b - pad;
      if (!bad) {
        bad = L.furniture.some((f) => x > f.x - pad && x < f.x + f.w + pad && y > f.y - pad && y < f.y + f.h + pad);
      }
      blocked[cy * cols + cx] = bad ? 1 : 0;
    }
  }
  return { cell, cols, rows, blocked };
}

function navCell(nav, x, y) {
  const cx = clamp(Math.floor((x - ROOM.l) / nav.cell), 0, nav.cols - 1);
  const cy = clamp(Math.floor((y - ROOM.t) / nav.cell), 0, nav.rows - 1);
  return cy * nav.cols + cx;
}

function navBlockedAt(nav, x, y) {
  return nav.blocked[navCell(nav, x, y)] === 1;
}

function nearestFreeCell(nav, x, y) {
  const i = navCell(nav, x, y);
  if (!nav.blocked[i]) return i;
  const cx = i % nav.cols, cy = Math.floor(i / nav.cols);
  for (let r = 1; r <= 6; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= nav.cols || ny >= nav.rows) continue;
        const j = ny * nav.cols + nx;
        if (!nav.blocked[j]) return j;
      }
    }
  }
  return i;
}

function cellCenter(nav, idx) {
  return {
    x: ROOM.l + (idx % nav.cols) * nav.cell + nav.cell / 2,
    y: ROOM.t + Math.floor(idx / nav.cols) * nav.cell + nav.cell / 2,
  };
}

function losClear(x1, y1, x2, y2) {
  const L = LEVELS[game.level];
  return !L.furniture.some((f) => segRect(x1, y1, x2, y2,
    { x: f.x - 12, y: f.y - 12, w: f.w + 24, h: f.h + 24 }));
}

function findPath(nav, sx, sy, tx, ty) {
  const { cell, cols, rows, blocked } = nav;
  const center = (i) => ({ x: ROOM.l + (i % cols) * cell + cell / 2, y: ROOM.t + Math.floor(i / cols) * cell + cell / 2 });
  const s = nearestFreeCell(nav, sx, sy);
  const g = nearestFreeCell(nav, tx, ty);
  if (s === g) return [{ x: tx, y: ty }];

  const total = cols * rows;
  const gScore = new Float32Array(total).fill(Infinity);
  const fScore = new Float32Array(total).fill(Infinity);
  const came = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);
  const open = [s];
  gScore[s] = 0;
  const gx = g % cols, gy = Math.floor(g / cols);
  const h = (i) => Math.hypot((i % cols) - gx, Math.floor(i / cols) - gy);
  fScore[s] = h(s);

  while (open.length) {
    let bi = 0;
    for (let k = 1; k < open.length; k++) if (fScore[open[k]] < fScore[open[bi]]) bi = k;
    const cur = open.splice(bi, 1)[0];
    if (cur === g) break;
    closed[cur] = 1;
    const cx = cur % cols, cy = Math.floor(cur / cols);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const ni = ny * cols + nx;
        if (blocked[ni] || closed[ni]) continue;
        if (dx && dy && (blocked[cy * cols + nx] || blocked[ny * cols + cx])) continue;
        const tentative = gScore[cur] + (dx && dy ? 1.414 : 1);
        if (tentative < gScore[ni] - 1e-6) {
          came[ni] = cur;
          gScore[ni] = tentative;
          fScore[ni] = tentative + h(ni);
          if (!open.includes(ni)) open.push(ni);
        }
      }
    }
  }

  if (came[g] === -1) return [{ x: tx, y: ty }];
  const idxs = [];
  let cur = g;
  while (cur !== -1) {
    idxs.push(cur);
    if (cur === s) break;
    cur = came[cur];
  }
  idxs.reverse();
  const pts = idxs.map(center);
  const out = [];
  let i = 0;
  while (i < pts.length - 1) {
    let j = pts.length - 1;
    while (j > i + 1 && !losClear(pts[i].x, pts[i].y, pts[j].x, pts[j].y)) j -= 1;
    out.push(pts[j]);
    i = j;
  }
  if (out.length && !navBlockedAt(nav, tx, ty)) out[out.length - 1] = { x: tx, y: ty };
  return out;
}

function stepHuman(dt, tx, ty, speed, turnRate) {
  human.repath -= dt;
  const goal = navBlockedAt(game.nav, tx, ty)
    ? cellCenter(game.nav, nearestFreeCell(game.nav, tx, ty))
    : { x: tx, y: ty };
  const stale = !human.pathTarget
    || dist(goal.x, goal.y, human.pathTarget.x, human.pathTarget.y) > 20
    || human.repath <= 0
    || !human.path
    || human.path.length === 0;
  if (stale) {
    human.path = findPath(game.nav, human.x, human.y, goal.x, goal.y);
    human.pathTarget = { x: goal.x, y: goal.y };
    human.repath = 0.45;
  }
  let node = human.path && human.path[0];
  if (!node) node = { x: goal.x, y: goal.y };
  let d = dist(human.x, human.y, node.x, node.y);
  if (d < 5 && human.path && human.path.length > 1) {
    human.path.shift();
    node = human.path[0];
    d = dist(human.x, human.y, node.x, node.y);
  }
  const ang = Math.atan2(node.y - human.y, node.x - human.x);
  human.baseDir = ang;
  human.dir = turnToward(human.dir, ang, dt * turnRate);
  const step = Math.min(speed * dt, d);
  human.x += Math.cos(ang) * step;
  human.y += Math.sin(ang) * step;
  return dist(human.x, human.y, goal.x, goal.y) < 8;
}

function updateHuman(dt) {
  const L = LEVELS[game.level];
  const speed = L.cone.speed * (game.swift ? 1.25 : 1);

  if (human.shout > 0) {
    human.shout -= dt;
    if (human.shout <= 0 && game.dog && dist(human.x, human.y, game.dog.x, game.dog.y) < 340) {
      wakeDog({ x: cat.x, y: cat.y }, false);
    }
  }

  if (human.state === 'chase') {
    updateChase(dt, L, speed);
    return;
  }

  if (human.state === 'search') {
    const t = human.target || human.lastSeen;
    if (!t) { toPatrol(L); return; }
    if (stepHuman(dt, t.x, t.y, speed * 1.15, 7)) {
      human.look += dt;
      human.sweep += dt * 3;
      human.dir = human.baseDir + Math.sin(human.sweep) * 0.7;
      if (human.look > 0.6 && isHidden(L) && dist(human.x, human.y, cat.x, cat.y) < 46) {
        catchCat();
        return;
      }
      if (human.look > 1.5) nextSearchSpot(L);
    }
    return;
  }

  if (human.state === 'listen') {
    human.listenTimer -= dt;
    if (human.target) {
      const want = Math.atan2(human.target.y - (human.y - 26), human.target.x - human.x);
      human.dir = turnToward(human.dir, want, dt * 5);
      human.baseDir = human.dir;
    }
    if (human.listenTimer <= 0) toPatrol(L);
    return;
  }

  if (human.state === 'patrol') {
    const wp = L.patrol[human.wp];
    if (stepHuman(dt, wp.x, wp.y, speed, 4.5)) {
      human.wait += dt;
      human.sweep += dt * 2.2;
      human.dir = human.baseDir + Math.sin(human.sweep) * 0.55;
      if (human.wait > 1.1) {
        human.wait = 0;
        human.wp = (human.wp + 1) % L.patrol.length;
      }
    }
  } else if (human.state === 'investigate') {
    const t = human.target;
    if (stepHuman(dt, t.x, t.y, speed * 1.25, 6)) {
      human.look += dt;
      human.sweep += dt * 3.4;
      human.dir = human.baseDir + Math.sin(human.sweep) * 0.8;
      if (human.look > human.lookFor) toPatrol(L);
    }
  }
}

function updateChase(dt, L, speed) {
  const seen = canSeeCat(L);
  if (seen) {
    human.lastSeen = { x: cat.x, y: cat.y };
    human.chaseTimer = 0;
  } else {
    human.chaseTimer += dt;
  }

  const t = human.lastSeen || { x: cat.x, y: cat.y };
  const px = seen ? t.x + cat.vx * 0.22 : t.x;
  const py = seen ? t.y + cat.vy * 0.22 : t.y;
  stepHuman(dt, px, py, speed * 1.6, 9);

  if (!isHidden(L) && game.invuln <= 0 && dist(human.x, human.y - 8, cat.x, cat.y) < 30) {
    catchCat();
    return;
  }

  if (!seen && human.chaseTimer > 1.4) startSearch(L);
}

function startSearch(L) {
  const base = human.lastSeen || { x: human.x, y: human.y };
  const spots = [];
  if (human.suspect) spots.push({ x: human.suspect.x, y: human.suspect.y });
  spots.push({ x: base.x, y: base.y });
  for (const off of [[80, 0], [-80, 0], [0, 80], [0, -80], [64, 64], [-64, -64]]) {
    const p = { x: base.x + off[0], y: base.y + off[1] };
    if (p.x > ROOM.l && p.x < ROOM.r && p.y > ROOM.t && p.y < ROOM.b && !navBlockedAt(game.nav, p.x, p.y)) spots.push(p);
  }
  const hides = L.hide
    .map((h) => ({ x: h.x + h.w / 2, y: h.y + h.h / 2, d: dist(base.x, base.y, h.x + h.w / 2, h.y + h.h / 2) }))
    .filter((h) => h.d < 260)
    .sort((a, b) => a.d - b.d)
    .slice(0, 2);
  for (const h of hides) spots.push({ x: h.x, y: h.y });

  human.state = 'search';
  human.searchSpots = spots.slice(0, 6);
  human.searchIdx = 0;
  human.target = human.searchSpots[0];
  human.look = 0;
  human.sweep = 0;
  human.alert = 40;
  human.path = null;
}

function nextSearchSpot(L) {
  human.searchIdx += 1;
  if (human.searchIdx >= human.searchSpots.length) { toPatrol(L); return; }
  human.target = human.searchSpots[human.searchIdx];
  human.look = 0;
  human.sweep = 0;
  human.path = null;
}

function startChase() {
  human.state = 'chase';
  human.lastSeen = { x: cat.x, y: cat.y };
  human.chaseTimer = 0;
  human.alert = 100;
  human.hear = 0;
  human.path = null;
  human.shout = 0.45;
  sfx.chase();
}

function toPatrol(L) {
  human.state = 'patrol';
  human.alert = 0;
  human.look = 0;
  human.wait = 0;
  human.searchTimer = 0;
  human.chaseTimer = 0;
  human.lastSeen = null;
  human.path = null;
  human.pathTarget = null;
  human.suspect = null;
  human.searchSpots = [];
  human.searchIdx = 0;
  human.hear = 0;
  human.wp = nearestWaypoint(L, human.x, human.y);
  human.baseDir = Math.atan2(L.patrol[human.wp].y - human.y, L.patrol[human.wp].x - human.x);
}

function isHidden(L) {
  if (game.noHide) return false;
  return cat.z < 6 && L.hide.some((h) => pointInRect(cat.x, cat.y, h));
}

function canSeeCat(L) {
  if (isHidden(L)) return false;
  const eyeX = human.x, eyeY = human.y - 26;
  const d = dist(eyeX, eyeY, cat.x, cat.y);
  if (d >= L.cone.range * (game.swift ? 1.15 : 1)) return false;
  const ang = Math.atan2(cat.y - eyeY, cat.x - eyeX);
  if (angleDiff(ang, human.dir) >= L.cone.half) return false;
  return !L.furniture.some((f) => cat.z < f.elev - 4 && segRect(eyeX, eyeY, cat.x, cat.y, f));
}

function nearestWaypoint(L, x, y) {
  let best = 0, bd = Infinity;
  L.patrol.forEach((p, i) => { const d = dist(x, y, p.x, p.y); if (d < bd) { bd = d; best = i; } });
  return best;
}

function turnToward(a, b, t) {
  const d = ((b - a + Math.PI * 3) % TAU) - Math.PI;
  return a + clamp(d, -t, t);
}

function updateDetection(dt) {
  const L = LEVELS[game.level];
  if (game.invuln > 0 || game.clearTimer > 0) return;
  if (human.state === 'chase') return;

  const hd = dist(human.x, human.y, cat.x, cat.y);
  const running = cat.grounded && !cat.sneak && Math.hypot(cat.vx, cat.vy) > 160;
  if (running && hd < 150) {
    human.hear += dt;
    if (human.hear > 0.4) {
      human.hear = 0;
      human.state = 'investigate';
      human.target = { x: cat.x, y: cat.y };
      human.look = 0;
      human.lookFor = 1.8;
      human.sweep = 0;
      human.alert = Math.min(human.alert, 50);
      human.path = null;
    }
  } else {
    human.hear = Math.max(0, human.hear - dt);
  }

  if (isHidden(L) && human.alert > 20 && hd < 320) {
    human.suspect = { x: cat.x, y: cat.y, t: 2.2 };
  }
  if (human.suspect) {
    human.suspect.t -= dt;
    if (human.suspect.t <= 0) human.suspect = null;
  }

  if (canSeeCat(L)) {
    const d = dist(human.x, human.y - 26, cat.x, cat.y);
    const sneaky = cat.sneak && d > 170 ? 0.55 : 1;
    human.alert = Math.min(100, human.alert + dt * 62 * sneaky);
    if (human.alert > 55 && Math.random() < dt * 2) sfx.alert();
    if (human.alert >= 100) startChase();
  } else {
    human.alert = Math.max(0, human.alert - dt * 34);
  }
}

function catchCat() {
  game.lives -= 1;
  game.levelCaught = true;
  game.flash = 0.9;
  game.invuln = 1.6;
  game.shake = 1;
  game.caughtText = 1.4;
  human.alert = 0;
  sfx.caught();
  if (game.lives <= 0) { game.mode = 'gameover'; return; }
  const L = LEVELS[game.level];
  cat.x = L.start.x; cat.y = L.start.y;
  cat.vx = cat.vy = 0; cat.pounce = 0;
  cat.z = 0; cat.vz = 0; cat.grounded = true;
  human.x = L.patrol[0].x; human.y = L.patrol[0].y;
  human.state = 'patrol'; human.wp = 1; human.wait = 0; human.alert = 0;
  human.lastSeen = null; human.chaseTimer = 0; human.searchTimer = 0;
  human.look = 0; human.lookFor = 2.2;
  human.path = null; human.pathTarget = null; human.suspect = null; human.shout = 0;
  human.baseDir = Math.atan2(L.patrol[1].y - human.y, L.patrol[1].x - human.x);
  human.dir = human.baseDir;
}

function updatePickups(dt) {
  for (const t of game.treatList) {
    t.pulse += dt * 3;
    if (!t.got && cat.z < 18 && dist(cat.x, cat.y, t.x, t.y) < 28) {
      t.got = true;
      game.treats += 1;
      sfx.chime();
      burst(t.x, t.y, '#ffd479', 10);
    }
  }

  const L = LEVELS[game.level];
  if (game.treatList.length > 0 && game.treats >= game.treatList.length && game.clearTimer <= 0) {
    if (cat.z < 18 && dist(cat.x, cat.y, 900, 540) < 34) {
      game.clearTimer = 1.6;
      sfx.win();
      burst(900, 540, L.accent, 26);
      const t = game.time - game.levelStart;
      const stars = 1 + (game.levelCaught ? 0 : 1) + (t <= 60 ? 1 : 0);
      game.stars = stars;
      game.lastRoom = { name: L.name, stars, time: t };
      game.levelStars.push({ level: game.level, time: t, stars });
      submitRoom(L, stars, t);
      const key = 'L' + game.level;
      const prev = game.best[key];
      if (!prev || t < prev.time) {
        game.best[key] = { time: t, stars };
        saveStore('ms-best', game.best);
      }
    }
  }

  if (wasPressed('knock') && !game.noKnock) {
    for (const o of game.objects) {
      if (!o.knocked && cat.z < 70 && dist(cat.x, cat.y, o.x, o.y) < 52) {
        o.knocked = true;
        o.fall = 0;
        startleDog(o.x, o.y, 240);
        human.alert = Math.min(human.alert, 35);
        human.look = 0;
        human.sweep = 0;
        human.target = { x: o.x, y: o.y };
        if (o.type === 'glass') {
          sfx.glass();
          human.state = 'investigate';
          human.lookFor = 5;
          burst(o.x, o.y, '#bcd3ea', 10);
        } else if (o.type === 'books') {
          sfx.books();
          human.state = 'listen';
          human.listenTimer = 2.5;
          burst(o.x, o.y, '#c98f5a', 6);
        } else {
          sfx.plant();
          human.state = 'investigate';
          human.lookFor = 3;
          game.mess = { x: o.x, y: o.y + 6, r: 46, t: 9 };
          burst(o.x, o.y, '#6f9b5a', 8);
        }
        break;
      }
    }
  }
}

function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    game.particles.push({
      x, y, vx: (Math.random() - 0.5) * 180, vy: (Math.random() - 0.5) * 180,
      life: 0.55, max: 0.55, color, size: 1.5 + Math.random() * 2.5,
    });
  }
}

function dust(x, y, n) {
  for (let i = 0; i < n; i++) {
    game.particles.push({
      x, y, vx: (Math.random() - 0.5) * 70, vy: -Math.random() * 40,
      life: 0.35, max: 0.35, color: '#a89a86', size: 1 + Math.random() * 2,
    });
  }
}

function updateParticles(dt) {
  for (const p of game.particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 120 * dt;
    p.vx *= 0.98;
  }
  game.particles = game.particles.filter((p) => p.life > 0);
}

// --------------------------------------------------------------------- draw
function draw() {
  if (game.mode === 'editor' && window.__editor) {
    window.__editor.draw();
    return;
  }
  const L = LEVELS[game.level];
  const touchUI = document.body.classList.contains('touch');
  const zoom = touchUI ? 1.3 : 1;

  ctx.save();
  if (zoom !== 1) {
    const vw = W / zoom;
    const vh = H / zoom;
    const cx = clamp(cat.x, vw / 2, W - vw / 2);
    const cy = clamp(cat.y, vh / 2, H - vh / 2);
    ctx.translate(W / 2 - cx * zoom, H / 2 - cy * zoom);
    ctx.scale(zoom, zoom);
  }
  if (game.shake > 0 && !game.reduceMotion) {
    ctx.translate((Math.random() - 0.5) * 6 * game.shake, (Math.random() - 0.5) * 6 * game.shake);
  }

  drawRoom(L);
  drawHazards(L);
  drawHideZones(L);
  drawFurniture(L);
  drawObjects();
  drawDog();
  drawFlap();
  drawTreats();
  drawParticles();
  drawHuman(L);
  if (game.mode !== 'title') drawCat();
  ctx.restore();

  if (game.mode !== 'title') drawHUD(L);

  if (game.flash > 0) {
    ctx.fillStyle = `rgba(190, 40, 50, ${game.flash * (game.reduceMotion ? 0.12 : 0.35)})`;
    ctx.fillRect(0, 0, W, H);
  }
  if (game.caughtText > 0) {
    text('CAUGHT!', W / 2, H / 2 - 40, 54, `rgba(255,120,120,${Math.min(1, game.caughtText)})`, 'center', 800);
  }

  drawVignette();
  drawThreatCue();
  if (human.state === 'chase' && game.mode === 'playing' && !game.reduceMotion) {
    const pulse = 0.10 + Math.sin(performance.now() / 180) * 0.04;
    const rg = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.8);
    rg.addColorStop(0, 'rgba(200,40,40,0)');
    rg.addColorStop(1, `rgba(200,40,40,${pulse})`);
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);
  }
  if (game.mode === 'title') drawTitle();
  if (game.mode === 'paused') drawPause();
  if (game.mode === 'rebind') drawRebind();
  if (game.mode === 'board') drawBoard();
  if (game.mode === 'gameover') drawOverlay('The human wins…', 'Enter to try again');
  if (game.mode === 'win') drawWin();
  if (game.clearTimer > 0 && game.mode === 'playing') {
    text(game.level < LEVELS.length - 1 ? 'Room cleared!' : 'Out the flap!',
      W / 2, 178, 42, '#ffe6ad', 'center', 800);
    text(`${'★'.repeat(game.stars)}${'☆'.repeat(3 - game.stars)}   ${fmt(game.time - game.levelStart)}`,
      W / 2, 218, 20, 'rgba(255,230,173,0.85)', 'center', 600);
    text('L: room board', W / 2, 246, 12, 'rgba(247,240,226,0.5)', 'center', 500);
  }
}

function drawRoom(L) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, L.wall);
  g.addColorStop(0.18, L.floor);
  g.addColorStop(1, shade(L.floor, -18));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.beginPath();
  ctx.rect(ROOM.l, ROOM.t, ROOM.r - ROOM.l, ROOM.b - ROOM.t);
  ctx.clip();
  ctx.strokeStyle = 'rgba(0,0,0,0.16)';
  ctx.lineWidth = 1;
  for (let y = ROOM.t + 18; y < ROOM.b; y += 26) {
    ctx.beginPath();
    ctx.moveTo(ROOM.l, y);
    ctx.lineTo(ROOM.r, y + 3);
    ctx.stroke();
  }
  for (let x = ROOM.l; x < ROOM.r; x += 120) {
    ctx.beginPath();
    ctx.moveTo(x, ROOM.t);
    ctx.lineTo(x + 30, ROOM.b);
    ctx.stroke();
  }
  ctx.restore();

  if (L.rug) {
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    roundRect(L.rug.x, L.rug.y, L.rug.w, L.rug.h, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.03)';
    roundRect(L.rug.x + 12, L.rug.y + 12, L.rug.w - 24, L.rug.h - 24, 10);
    ctx.stroke();
  }

  for (const lamp of L.lamps) {
    const rg = ctx.createRadialGradient(lamp.x, lamp.y, 10, lamp.x, lamp.y, lamp.r);
    rg.addColorStop(0, 'rgba(255, 214, 150, 0.20)');
    rg.addColorStop(0.6, 'rgba(255, 196, 120, 0.07)');
    rg.addColorStop(1, 'rgba(255, 180, 100, 0)');
    ctx.fillStyle = rg;
    ctx.fillRect(lamp.x - lamp.r, lamp.y - lamp.r, lamp.r * 2, lamp.r * 2);
  }

  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(0, 0, W, ROOM.t - 12);
  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  ctx.fillRect(0, ROOM.t - 12, W, 4);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(0, ROOM.t - 8, W, 8);

  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 6;
  ctx.strokeRect(ROOM.l - 3, ROOM.t - 3, ROOM.r - ROOM.l + 6, ROOM.b - ROOM.t + 6);
}

function drawHazards(L) {
  for (const n of L.noisy) {
    if (n.type === 'wet') {
      ctx.fillStyle = 'rgba(110,180,210,0.10)';
      roundRect(n.x, n.y, n.w, n.h, 12);
      ctx.fill();
      ctx.strokeStyle = 'rgba(160,220,240,0.12)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 4; i++) {
        const yy = n.y + 20 + i * 30;
        ctx.beginPath();
        ctx.moveTo(n.x + 14, yy);
        ctx.lineTo(n.x + n.w - 14, yy + 4);
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = 'rgba(90,70,40,0.22)';
      roundRect(n.x, n.y, n.w, n.h, 4);
      ctx.fill();
      ctx.strokeStyle = 'rgba(216,176,112,0.16)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 6; i++) {
        const yy = n.y + 10 + i * 26;
        ctx.beginPath();
        ctx.moveTo(n.x + 6, yy);
        ctx.lineTo(n.x + n.w - 6, yy + 3);
        ctx.stroke();
      }
    }
  }
}

function drawHideZones(L) {
  for (const h of L.hide) {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    roundRect(h.x, h.y, h.w, h.h, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function drawFurniture(L) {
  for (const f of L.furniture) {
    const base = furnitureColor(f.type);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = base;
    roundRect(f.x, f.y, f.w, f.h, 8);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    roundRect(f.x + 4, f.y + 4, f.w - 8, Math.min(14, f.h * 0.22), 6);
    ctx.fill();

    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2;
    roundRect(f.x, f.y, f.w, f.h, 8);
    ctx.stroke();

    if (f.type === 'sofa' || f.type === 'armchair') {
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      roundRect(f.x + 8, f.y + 10, f.w - 16, f.h - 26, 8);
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      roundRect(f.x + 12, f.y + f.h - 20, f.w - 24, 12, 6);
      ctx.fill();
    }
    if (f.type === 'shelf') {
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      for (let i = 1; i < 4; i++) {
        const yy = f.y + (f.h / 4) * i;
        ctx.beginPath();
        ctx.moveTo(f.x + 8, yy);
        ctx.lineTo(f.x + f.w - 8, yy);
        ctx.stroke();
      }
    }
    if (f.type === 'bed') {
      ctx.fillStyle = 'rgba(255,255,255,0.09)';
      roundRect(f.x + 14, f.y + 14, f.w - 28, f.h * 0.45, 10);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      roundRect(f.x + 22, f.y + 20, 70, 34, 10);
      ctx.fill();
    }
    if (f.type === 'counter' || f.type === 'dresser' || f.type === 'fridge') {
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(f.x + 10, f.y + f.h * 0.55);
      ctx.lineTo(f.x + f.w - 10, f.y + f.h * 0.55);
      ctx.stroke();
    }
  }
}

function furnitureColor(type) {
  switch (type) {
    case 'sofa': return '#3d5457';
    case 'armchair': return '#35595a';
    case 'bed': return '#4b3f5e';
    case 'shelf': return '#43382c';
    case 'table': return '#55402c';
    case 'fridge': return '#565f66';
    case 'counter': return '#4d3d2b';
    case 'dresser': return '#4a3a44';
    case 'chest': return '#4a3a2a';
    case 'stool': return '#43362a';
    case 'tub': return '#3a5a66';
    case 'sink': return '#3e5a63';
    case 'toilet': return '#4a5a60';
    case 'basket': return '#4a4034';
    case 'console': return '#4a3a2c';
    case 'rack': return '#433a2e';
    case 'bench': return '#4a3a2c';
    case 'hedge': return '#2f4a2c';
    case 'shed': return '#4a3a2e';
    case 'tree': return '#3a2f26';
    default: return '#443a30';
  }
}

function drawObjects() {
  for (const o of game.objects) {
    ctx.save();
    ctx.translate(o.x, o.y);
    if (o.knocked) {
      ctx.rotate(o.fall * 1.2);
      ctx.globalAlpha = 0.85;
    }

    if (o.type === 'glass') {
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath();
      ctx.ellipse(0, 14, 11, 4, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#9fb0c8';
      ctx.beginPath();
      ctx.ellipse(0, 0, 9, 13, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#c8d6ea';
      ctx.beginPath();
      ctx.ellipse(-2, -4, 4, 5, -0.4, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#6f7f95';
      ctx.beginPath();
      ctx.ellipse(0, -13, 6, 3, 0, 0, TAU);
      ctx.fill();
    } else if (o.type === 'books') {
      const cols = ['#c98f5a', '#8f6f52', '#a85f52'];
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = cols[i];
        roundRect(-11, 8 - i * 5, 22, 5, 1.5);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.25)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath();
      ctx.ellipse(0, 13, 12, 4, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#8a5a3c';
      ctx.beginPath();
      ctx.moveTo(-10, 12);
      ctx.lineTo(-7, -2);
      ctx.lineTo(7, -2);
      ctx.lineTo(10, 12);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#4f7a44';
      for (const [dx, dy, r] of [[-6, -10, 7], [4, -14, 8], [9, -6, 6]]) {
        ctx.beginPath();
        ctx.ellipse(dx, dy, r, r * 0.6, dx * 0.1, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();

    if (!o.knocked && dist(cat.x, cat.y, o.x, o.y) < 52) {
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(o.x, o.y - 2, 18, 0, TAU);
      ctx.stroke();
      text('E', o.x, o.y - 26, 10, 'rgba(255,255,255,0.45)', 'center', 700);
    }
  }

  if (game.mess) {
    ctx.globalAlpha = Math.min(1, game.mess.t / 3);
    ctx.fillStyle = '#5a4128';
    ctx.beginPath();
    ctx.ellipse(game.mess.x, game.mess.y, game.mess.r, game.mess.r * 0.55, 0, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

function drawDog() {
  const d = game.dog;
  if (!d) return;
  const fox = d.kind === 'fox';
  const awake = d.state === 'awake';
  const stir = !awake && d.noise > 8;

  ctx.save();
  ctx.translate(d.x, d.y);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(0, 15, 28, 8, 0, 0, TAU);
  ctx.fill();

  ctx.scale(d.face, 1);

  ctx.strokeStyle = fox ? '#a2531f' : '#7a5b3e';
  ctx.lineWidth = fox ? 9 : 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-24, -2);
  ctx.quadraticCurveTo(-36, -8, -34, -20);
  ctx.stroke();

  ctx.fillStyle = fox ? '#b5652f' : '#8a6a4a';
  ctx.beginPath();
  ctx.ellipse(-2, -2, 27, 15, 0, 0, TAU);
  ctx.fill();

  ctx.fillStyle = fox ? '#96501f' : '#75583d';
  ctx.beginPath();
  ctx.ellipse(-10, -6, 14, 9, -0.2, 0, TAU);
  ctx.fill();

  ctx.fillStyle = fox ? '#c47a3e' : '#96734f';
  ctx.beginPath();
  ctx.arc(22, -12, 13, 0, TAU);
  ctx.fill();

  ctx.fillStyle = fox ? '#8a4518' : '#6b4e35';
  ctx.beginPath();
  ctx.moveTo(14, -22);
  ctx.lineTo(10, -36);
  ctx.lineTo(24, -26);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(30, -22);
  ctx.lineTo(34, -35);
  ctx.lineTo(38, -20);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = fox ? '#e0c19a' : '#a8835c';
  ctx.beginPath();
  ctx.ellipse(33, -9, 8, 6, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#2a2118';
  ctx.beginPath();
  ctx.ellipse(39, -11, 2.4, 2, 0, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = '#2a2118';
  ctx.lineWidth = 1.4;
  if (awake) {
    ctx.fillStyle = '#2a2118';
    ctx.beginPath();
    ctx.arc(25, -16, 2, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(33, -16, 2, 0, TAU);
    ctx.fill();
  } else {
    const lid = stir ? 0.4 : 0;
    ctx.beginPath();
    ctx.arc(25, -16, 3, 0.15 + lid, Math.PI - 0.15 - lid);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(33, -16, 3, 0.15 + lid, Math.PI - 0.15 - lid);
    ctx.stroke();
  }
  ctx.restore();

  if (!awake) {
    const z = (performance.now() / 900) % 1;
    ctx.globalAlpha = 1 - z;
    text('z', d.x + 22, d.y - 42 - z * 18, 12 + z * 6, 'rgba(220,230,255,0.7)', 'center', 700);
    ctx.globalAlpha = 1;
  }

  if (d.bark > 0) {
    text(fox ? 'YIP' : 'WOOF', d.x, d.y - 52, 16, `rgba(255,150,120,${Math.min(1, d.bark)})`, 'center', 800);
  } else if (stir && !awake) {
    const w = 44, x = d.x - w / 2, y = d.y - 46;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    roundRect(x, y, w, 5, 2.5);
    ctx.fill();
    ctx.fillStyle = d.noise > 70 ? '#ff6b6b' : '#ffb84d';
    roundRect(x, y, (w * d.noise) / 100, 5, 2.5);
    ctx.fill();
  }
}

function drawFlap() {
  const x = 900, y = 540;
  const active = game.treatList.length > 0 && game.treats >= game.treatList.length;
  ctx.save();
  ctx.translate(x, y);
  const glow = active ? 0.35 + Math.sin(performance.now() / 260) * 0.15 : 0.08;
  const rg = ctx.createRadialGradient(0, 0, 4, 0, 0, 52);
  rg.addColorStop(0, `rgba(160, 230, 190, ${glow})`);
  rg.addColorStop(1, 'rgba(160, 230, 190, 0)');
  ctx.fillStyle = rg;
  ctx.fillRect(-52, -52, 104, 104);
  ctx.fillStyle = active ? '#2f5a4a' : '#242a2a';
  ctx.beginPath();
  ctx.moveTo(-22, 20);
  ctx.lineTo(-22, -4);
  ctx.arc(0, -4, 22, Math.PI, 0);
  ctx.lineTo(22, 20);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = active ? 'rgba(160,230,190,0.8)' : 'rgba(255,255,255,0.15)';
  ctx.lineWidth = 2;
  ctx.stroke();
  text(active ? 'FLAP' : 'LOCKED', 0, 34, 10, active ? 'rgba(160,230,190,0.9)' : 'rgba(255,255,255,0.25)', 'center', 700);
  ctx.restore();
}

function drawTreats() {
  for (const t of game.treatList) {
    if (t.got) continue;
    const bob = Math.sin(t.pulse) * 3;
    const glow = 0.4 + Math.sin(t.pulse * 1.4) * 0.15;
    ctx.save();
    ctx.translate(t.x, t.y + bob);
    const rg = ctx.createRadialGradient(0, 0, 2, 0, 0, 30);
    rg.addColorStop(0, `rgba(255, 214, 120, ${glow})`);
    rg.addColorStop(1, 'rgba(255, 214, 120, 0)');
    ctx.fillStyle = rg;
    ctx.fillRect(-30, -30, 60, 60);
    ctx.fillStyle = '#ffd479';
    ctx.beginPath();
    ctx.ellipse(0, 0, 11, 7, 0, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(9, 0);
    ctx.lineTo(16, -6);
    ctx.lineTo(16, 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(80,50,20,0.75)';
    ctx.beginPath();
    ctx.arc(-4, -1.5, 1.4, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}

function drawParticles() {
  for (const p of game.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawHuman(L) {
  const eyeX = human.x, eyeY = human.y - 26;

  ctx.save();
  ctx.translate(eyeX, eyeY);
  ctx.rotate(human.dir);
  const chasing = human.state === 'chase';
  const coneRange = L.cone.range * (game.swift ? 1.15 : 1);
  const rg = ctx.createRadialGradient(0, 0, 10, 0, 0, coneRange);
  if (chasing) {
    rg.addColorStop(0, 'rgba(255, 120, 105, 0.26)');
    rg.addColorStop(0.55, 'rgba(255, 110, 95, 0.12)');
    rg.addColorStop(1, 'rgba(255, 100, 90, 0)');
  } else {
    rg.addColorStop(0, 'rgba(255, 240, 190, 0.22)');
    rg.addColorStop(0.55, 'rgba(255, 230, 170, 0.10)');
    rg.addColorStop(1, 'rgba(255, 220, 150, 0)');
  }
  ctx.fillStyle = rg;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, coneRange, -L.cone.half, L.cone.half);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(human.x, human.y);
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = '#2b2f38';
  roundRect(-13, -34, 26, 40, 10);
  ctx.fill();
  ctx.fillStyle = '#23272f';
  roundRect(-10, -2, 8, 16, 4);
  ctx.fill();
  roundRect(2, -2, 8, 16, 4);
  ctx.fill();
  ctx.fillStyle = '#333945';
  roundRect(-16, -30, 6, 22, 3);
  ctx.fill();
  roundRect(10, -30, 6, 22, 3);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#d8b28f';
  ctx.beginPath();
  ctx.arc(0, -46, 11, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#20242b';
  ctx.beginPath();
  ctx.arc(0, -49, 11, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,214,150,0.25)';
  ctx.beginPath();
  ctx.arc(Math.cos(human.dir) * 6, -46 + Math.sin(human.dir) * 5, 4, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#ffd479';
  ctx.beginPath();
  ctx.arc(Math.cos(human.dir) * 14, -26 + Math.sin(human.dir) * 8, 3.5, 0, TAU);
  ctx.fill();
  ctx.restore();

  if (human.state === 'chase') {
    text('!!', human.x, human.y - 78, 26, '#ff6b6b', 'center', 800);
  } else if (human.state === 'search' || human.state === 'listen' || human.state === 'investigate') {
    text('?', human.x, human.y - 74, 22, '#ffd479', 'center', 800);
  } else if (human.alert > 20) {
    text('!', human.x, human.y - 74, 22, '#ff7a7a', 'center', 800);
  }

  if (human.alert > 0.5) {
    const w = 54, x = human.x - w / 2, y = human.y - 66;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    roundRect(x, y, w, 6, 3);
    ctx.fill();
    const col = human.state === 'chase' ? '#ff4d4d' : human.alert > 70 ? '#ff6b6b' : human.alert > 35 ? '#ffb84d' : '#8fe3a8';
    ctx.fillStyle = col;
    roundRect(x, y, (w * human.alert) / 100, 6, 3);
    ctx.fill();
    text(String(Math.round(human.alert)), x + w + 8, y + 3, 9, col, 'left', 700);
  }
}

function drawCat() {
  const speed = Math.hypot(cat.vx, cat.vy);
  const moving = speed > 12;
  const bob = moving ? Math.sin(cat.step) * (cat.sneak ? 1 : 2.2) : Math.sin(performance.now() / 600) * 0.8;
  const crouch = cat.sneak ? 5 : 0;
  const stretch = cat.stretch;

  const lift = cat.z * 0.55;

  ctx.save();
  ctx.translate(cat.x, cat.y + 12);
  const shrink = Math.max(0.55, 1 - cat.z / 170);
  ctx.scale(shrink, shrink);
  ctx.fillStyle = `rgba(0,0,0,${0.35 * Math.max(0.25, 1 - cat.z / 150)})`;
  ctx.beginPath();
  ctx.ellipse(0, 0, 18, 6, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(cat.x, cat.y - lift + bob);
  const catScale = 1.16 * (1 + cat.z / 600);
  ctx.scale(cat.face * catScale * (1 + cat.squash * 0.22), catScale * (1 - cat.squash * 0.3));

  ctx.strokeStyle = '#e9e4da';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  const tailWave = Math.sin(performance.now() / 240 + cat.step) * 6 + clamp(-cat.vx * 0.015, -5, 5);
  ctx.moveTo(-13, -2);
  ctx.quadraticCurveTo(-30, -2 + tailWave * 0.4, -33, -16 + tailWave * 0.8 - (cat.grounded ? 0 : 6));
  ctx.stroke();

  const bodyW = 26 + stretch * 8;
  const bodyH = 16 - crouch * 0.6;
  ctx.fillStyle = '#f2ede3';
  ctx.beginPath();
  ctx.ellipse(0, -2 - crouch * 0.4, bodyW / 2, bodyH / 2, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(20,16,12,0.35)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = '#dcd4c6';
  ctx.beginPath();
  ctx.ellipse(-6, -5 - crouch * 0.4, bodyW / 3.4, bodyH / 3.4, -0.1, 0, TAU);
  ctx.fill();

  const headX = 12 + stretch * 4;
  const headY = -10 - crouch * 0.7;
  ctx.fillStyle = '#f7f2e9';
  ctx.beginPath();
  ctx.arc(headX, headY, 10, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(20,16,12,0.3)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const earBack = crouch * 0.55;
  ctx.fillStyle = '#f7f2e9';
  ctx.beginPath();
  ctx.moveTo(headX - 7, headY - 6);
  ctx.lineTo(headX - 9 - earBack, headY - 16 + earBack * 0.5);
  ctx.lineTo(headX - 1, headY - 9);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(headX + 7, headY - 6);
  ctx.lineTo(headX + 9 - earBack, headY - 16 + earBack * 0.5);
  ctx.lineTo(headX + 1, headY - 9);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#e7b7b7';
  ctx.beginPath();
  ctx.moveTo(headX - 6.5, headY - 7.5);
  ctx.lineTo(headX - 7.5, headY - 13);
  ctx.lineTo(headX - 3, headY - 9);
  ctx.closePath();
  ctx.fill();

  const blink = Math.sin(performance.now() / 1700) > 0.985 ? 0.15 : 1;
  ctx.fillStyle = '#2c2a28';
  ctx.beginPath();
  ctx.ellipse(headX - 3.5, headY - 1, 1.6, 2.2 * blink, 0, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(headX + 3.5, headY - 1, 1.6, 2.2 * blink, 0, 0, TAU);
  ctx.fill();

  ctx.fillStyle = '#d98d8d';
  ctx.beginPath();
  ctx.moveTo(headX + 0.5, headY + 2.5);
  ctx.lineTo(headX - 1.2, headY + 4);
  ctx.lineTo(headX + 2.2, headY + 4);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(40,35,30,0.45)';
  ctx.lineWidth = 0.8;
  for (const dy of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(headX + 3, headY + 3);
    ctx.lineTo(headX + 13, headY + 2 + dy * 2);
    ctx.stroke();
  }

  if (moving) {
    ctx.fillStyle = '#e6dfd2';
    const paw = Math.sin(cat.step * 1.6) * 4;
    ctx.beginPath();
    ctx.ellipse(6, 8, 4, 2.4, 0, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-6, 8 + paw * 0.4, 4, 2.4, 0, 0, TAU);
    ctx.fill();
  }

  const L = LEVELS[game.level];
  if (isHidden(L)) {
    text('hidden', 0, -34, 9, 'rgba(159,224,192,0.8)', 'center', 700);
  }

  ctx.restore();

  if (cat.pounceCd > 0) {
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cat.x, cat.y - 30 - cat.z * 0.55, 5, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - cat.pounceCd / 0.85));
    ctx.stroke();
  }
}

function paw(x, y, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y + 3, 5, 4, 0, 0, TAU);
  ctx.fill();
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.arc(x + i * 3.4, y - 4, 1.7, 0, TAU);
    ctx.fill();
  }
}

function drawHUD(L) {
  ctx.fillStyle = 'rgba(10, 9, 11, 0.55)';
  ctx.fillRect(0, 0, W, 74);
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  ctx.fillRect(0, 73, W, 1);

  const hudBig = document.body.classList.contains('touch') ? 1.15 : 1;
  text(L.name, 28, 30, 19 * hudBig, '#f4eee4', 'left', 700);
  text(`${game.level + 1} / ${LEVELS.length}`, 28, 52, 12, 'rgba(244,238,228,0.45)', 'left', 600);
  if (game.daily) {
    text(`Daily ${game.dailyDate}`, W / 2, 52, 11, '#8fd0c6', 'center', 700);
  }
  if (game.modifier !== 'standard') {
    text(`Challenge: ${modifierLabel()}`, W / 2, 68, 11, '#ffb84d', 'center', 700);
  }

  const pips = Math.max(1, game.treatList.length);
  for (let i = 0; i < pips; i++) {
    const x = 300 + i * 26, y = 34;
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, TAU);
    ctx.fillStyle = i < game.treats ? '#ffd479' : 'rgba(255,255,255,0.12)';
    ctx.fill();
    if (i < game.treats) {
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.arc(x - 2, y - 2, 2, 0, TAU);
      ctx.fill();
    }
  }
  text('treats', 292, 52, 10 * hudBig, 'rgba(244,238,228,0.4)', 'left', 600);

  for (let i = 0; i < 9; i++) paw(600 + i * 18, 34, i < game.lives ? '#f4eee4' : 'rgba(255,255,255,0.12)');
  text('nine lives', 592, 52, 10 * hudBig, 'rgba(244,238,228,0.4)', 'left', 600);

  const mm = Math.floor(game.time / 60);
  const ss = Math.floor(game.time % 60).toString().padStart(2, '0');
  text(`${mm}:${ss}`, W - 28, 30, 18 * hudBig, '#f4eee4', 'right', 700);
  text(document.body.classList.contains('touch') ? 'II pause · M mute' : 'Esc pause · M mute', W - 28, 52, 10 * hudBig, 'rgba(244,238,228,0.4)', 'right', 600);

  if (game.hint > 0) {
    ctx.globalAlpha = Math.min(1, game.hint);
    const touchOn = document.body.classList.contains('touch');
    text(touchOn && game.level === 0
      ? 'Stick moves · SNEAK keeps you quiet · LEAP onto furniture · E knocks'
      : game.hintText, W / 2, 94, touchOn ? 16 : 13, 'rgba(255,240,210,0.85)', 'center', 600);
    ctx.globalAlpha = 1;
  }

  if (game.treatList.length > 0 && game.treats >= game.treatList.length && game.clearTimer <= 0) {
    const a = 0.6 + Math.sin(performance.now() / 300) * 0.25;
    text('The flap is open — get out!', W / 2, 92, 14, `rgba(159,224,192,${a})`, 'center', 700);
  }
  if (game.fsHint > 0) {
    text('Fullscreen is not available here — on iPhone use Add to Home Screen', W / 2, 112, 12, 'rgba(255,184,77,0.9)', 'center', 600);
  }
}

function drawVignette() {
  const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.85);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function drawTitle() {
  ctx.fillStyle = 'rgba(8, 7, 10, 0.72)';
  ctx.fillRect(0, 0, W, H);

  const cx = W / 2, cy = 205;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = '#f4eee4';
  ctx.beginPath();
  ctx.arc(0, 0, 66, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-52, -36); ctx.lineTo(-64, -104); ctx.lineTo(-16, -62); ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(52, -36); ctx.lineTo(64, -104); ctx.lineTo(16, -62); ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#e7b7b7';
  ctx.beginPath();
  ctx.moveTo(-50, -44); ctx.lineTo(-56, -86); ctx.lineTo(-28, -62); ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(50, -44); ctx.lineTo(56, -86); ctx.lineTo(28, -62); ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#2c2a28';
  const blink = Math.sin(performance.now() / 900) > 0.97 ? 0.12 : 1;
  ctx.beginPath(); ctx.ellipse(-24, -6, 7, 12 * blink, 0, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.ellipse(24, -6, 7, 12 * blink, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#d98d8d';
  ctx.beginPath(); ctx.moveTo(0, 14); ctx.lineTo(-9, 24); ctx.lineTo(9, 24); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(40,35,30,0.5)';
  ctx.lineWidth = 2;
  for (const s of [-1, 1]) {
    for (const dy of [-4, 4]) {
      ctx.beginPath();
      ctx.moveTo(s * 18, 20);
      ctx.lineTo(s * 70, 16 + dy);
      ctx.stroke();
    }
  }
  ctx.restore();

  const touchUI = document.body.classList.contains('touch');
  const ts = touchUI ? 1.28 : 1;
  text('MIDNIGHT SNACK', W / 2, 352, 54 * ts, '#f7f0e2', 'center', 800);
  text("a cat burglar's night", W / 2, 396, 18 * ts, 'rgba(247,240,226,0.55)', 'center', 500);
  const a = 0.6 + Math.sin(performance.now() / 420) * 0.35;
  text(touchUI ? 'Tap to prowl' : 'Press Enter to prowl', W / 2, 438, 22 * ts, `rgba(255,212,121,${a})`, 'center', 700);
  text(`C: challenge — ${modifierLabel()}`, W / 2, 474, 15 * ts, 'rgba(255,184,77,0.85)', 'center', 600);
  const dailyBest = loadStore('ms-daily', null);
  const dailyToday = dailyBest && dailyBest.date === todayKey();
  text(`D: daily — ${dailyToday ? `${dailyBest.stars}/${LEVELS.length * 3} · ${fmt(dailyBest.time)}` : 'not played today'}`,
    W / 2, 500, 15 * ts, 'rgba(143,208,198,0.85)', 'center', 600);
  text(`L: board · N: name (${playerName()}) · E: level editor`, W / 2, 526, 14 * ts, 'rgba(247,240,226,0.55)', 'center', 600);
  if (!touchUI) {
    text('Steal five treats · leap onto the furniture · knock glass, books or plants · escape the flap',
      W / 2, 550, 11, 'rgba(247,240,226,0.4)', 'center', 500);
  }
  text(LEVELS.map((L, i) => `${i + 1} ${L.name.replace('The ', '')}`).join(' · ').slice(0, 120),
    W / 2, 570, 12 * ts, 'rgba(255,212,121,0.45)', 'center', 600);
}

function drawThreatCue() {
  if (game.mode !== 'playing') return;
  const active = human.state === 'chase' || human.state === 'search' || human.alert > 55;
  if (!active) return;
  const ang = Math.atan2(human.y - cat.y, human.x - cat.x);
  const x = W / 2 + Math.cos(ang) * (W / 2 - 40);
  const y = H / 2 + Math.sin(ang) * (H / 2 - 40);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.fillStyle = human.state === 'chase' ? 'rgba(255,80,80,0.9)' : 'rgba(255,180,80,0.85)';
  ctx.beginPath();
  ctx.moveTo(11, 0);
  ctx.lineTo(-6, -8);
  ctx.lineTo(-2, 0);
  ctx.lineTo(-6, 8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawBoard() {
  ctx.fillStyle = 'rgba(8, 7, 10, 0.85)';
  ctx.fillRect(0, 0, W, H);
  const x = W / 2 - 270, y = 70, w = 540, h = 470;
  ctx.fillStyle = 'rgba(24, 21, 26, 0.97)';
  roundRect(x, y, w, h, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  ctx.stroke();

  text(boardState.title || 'Daily board', W / 2, y + 44, 28, '#f7f0e2', 'center', 800);
  const kind = boardState.key.startsWith('room:') ? 'room board' : boardState.key.slice(4);
  text(`${kind} · ${boardState.remote ? 'shared' : 'this device'}`,
    W / 2, y + 74, 12, 'rgba(247,240,226,0.5)', 'center', 500);

  if (boardState.loading && !boardState.entries.length) {
    text('Loading…', W / 2, y + 160, 16, 'rgba(247,240,226,0.5)', 'center', 500);
  } else if (!boardState.entries.length) {
    text('No scores yet today — be the first.', W / 2, y + 160, 15, 'rgba(247,240,226,0.5)', 'center', 500);
  } else {
    boardState.entries.forEach((e, i) => {
      const yy = y + 108 + i * 30;
      const mine = e.name === playerName();
      text(`${i + 1}.`, x + 46, yy, 14, 'rgba(247,240,226,0.45)', 'left', 600);
      text(String(e.name).slice(0, 16), x + 84, yy, 15, mine ? '#ffd479' : '#f7f0e2', 'left', 600);
      text(`${e.stars}/${boardState.max}`, x + 360, yy, 14, '#8fd0c6', 'right', 700);
      text(fmt(Number(e.time) || 0), x + w - 46, yy, 14, 'rgba(247,240,226,0.75)', 'right', 600);
    });
  }

  const hint = boardState.key.startsWith('room:')
    ? `[ ] switch room · D daily · L/Esc close · N name (${playerName()})`
    : `D daily · L/Esc close · N name (${playerName()})`;
  text(hint, W / 2, y + h - 26, 12, 'rgba(247,240,226,0.45)', 'center', 500);
}

function drawPause() {
  ctx.fillStyle = 'rgba(8, 7, 10, 0.78)';
  ctx.fillRect(0, 0, W, H);
  const x = W / 2 - 230, y = 96, w = 460, h = 392;
  ctx.fillStyle = 'rgba(24, 21, 26, 0.96)';
  roundRect(x, y, w, h, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  ctx.stroke();

  text('Paused', W / 2, y + 48, 34, '#f7f0e2', 'center', 800);
  const rows = [
    ['Arrows / WASD', 'move'],
    ['Shift', 'sneak (silent)'],
    ['Space', 'leap / jump onto furniture'],
    ['E', 'knock an object'],
    ['Esc / Enter', 'resume'],
    ['R', 'restart room'],
    ['M', `sound: ${muted ? 'off' : 'on'}`],
    ['V', `reduced motion: ${game.reduceMotion ? 'on' : 'off'}`],
    ['K', 'rebind keys'],
    ['F', 'fullscreen'],
  ];
  rows.forEach(([k, v], i) => {
    const yy = y + 92 + i * 25;
    text(k, x + 44, yy, 14, '#ffd479', 'left', 700);
    text(v, x + 190, yy, 14, 'rgba(247,240,226,0.8)', 'left', 500);
  });
  const touchOn = document.body.classList.contains('touch');
  text(touchOn
    ? 'Touch: stick move · LEAP · E · SNEAK · II pause'
    : pad.connected
      ? 'Gamepad: A leap · B knock · X sneak · Start pause'
      : 'The dog hears running; the human sees light.', W / 2, y + h - 24, 12, 'rgba(247,240,226,0.4)', 'center', 500);
}

function drawRebind() {
  ctx.fillStyle = 'rgba(8, 7, 10, 0.82)';
  ctx.fillRect(0, 0, W, H);
  const x = W / 2 - 250, y = 90, w = 500, h = 420;
  ctx.fillStyle = 'rgba(24, 21, 26, 0.97)';
  roundRect(x, y, w, h, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  ctx.stroke();

  text('Rebind keys', W / 2, y + 44, 30, '#f7f0e2', 'center', 800);
  REBIND_ACTIONS.forEach(([action, label], i) => {
    const yy = y + 96 + i * 38;
    const active = i === game.rebindIndex;
    if (active) {
      ctx.fillStyle = 'rgba(255,212,121,0.10)';
      roundRect(x + 28, yy - 16, w - 56, 32, 8);
      ctx.fill();
    }
    text(label, x + 48, yy, 16, active ? '#ffd479' : 'rgba(247,240,226,0.75)', 'left', 600);
    text(bindings[action].map(keyLabel).join(' / '), x + w - 48, yy, 16, active ? '#ffd479' : 'rgba(247,240,226,0.55)', 'right', 700);
  });
  text('Press a key to bind · Backspace resets all · Esc cancels', W / 2, y + h - 34, 12, 'rgba(247,240,226,0.45)', 'center', 500);
}

function drawOverlay(title, sub) {
  ctx.fillStyle = 'rgba(8, 7, 10, 0.7)';
  ctx.fillRect(0, 0, W, H);
  text(title, W / 2, H / 2 - 20, 46, '#f7f0e2', 'center', 800);
  text(sub, W / 2, H / 2 + 36, 17, 'rgba(247,240,226,0.6)', 'center', 500);
}

function fmt(t) {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function drawWin() {
  ctx.fillStyle = 'rgba(8, 7, 10, 0.78)';
  ctx.fillRect(0, 0, W, H);
  text('Out into the night.', W / 2, 200, 50, '#f7f0e2', 'center', 800);
  text('Nine lives, five treats a room, one very tired human.', W / 2, 252, 17, 'rgba(247,240,226,0.6)', 'center', 500);
  const mm = Math.floor(game.time / 60);
  const ss = Math.floor(game.time % 60).toString().padStart(2, '0');
  text(`Time ${mm}:${ss}   ·   Lives left ${game.lives}`, W / 2, 312, 22, '#ffd479', 'center', 700);
  const total = game.levelStars.reduce((a, b) => a + b.stars, 0);
  text(`${'★'.repeat(total)}${'☆'.repeat(Math.max(0, LEVELS.length * 3 - total))}   ${total}/${LEVELS.length * 3}`, W / 2, 356, 24, '#ffe6ad', 'center', 700);
  const bests = LEVELS.map((L, i) => game.best['L' + i] ? `${L.name.replace('The ', '')} ${fmt(game.best['L' + i].time)}` : null).filter(Boolean);
  if (bests.length) text(`Best: ${bests.join(' · ')}`, W / 2, 390, 13, 'rgba(247,240,226,0.5)', 'center', 500);
  if (game.daily) {
    text(`Daily ${game.dailyDate}`, W / 2, 410, 13, '#8fd0c6', 'center', 700);
    if (boardState.entries.length && boardState.key === boardKeyDaily(game.dailyDate)) {
      const top = boardState.entries.slice(0, 3)
        .map((e, i) => `${i + 1}. ${e.name} ${e.stars}★ ${fmt(e.time)}`).join('   ');
      text(top, W / 2, 432, 12, 'rgba(247,240,226,0.65)', 'center', 500);
    }
  }
  const rank = game.lives >= 8 ? 'Purr-fect' : game.lives >= 5 ? 'Sneaky' : 'Scruffy but free';
  text(rank, W / 2, 456, 28, '#9fe0c0', 'center', 800);
  const a = 0.6 + Math.sin(performance.now() / 420) * 0.35;
  text('Press Enter to prowl again', W / 2, 492, 18, `rgba(255,212,121,${a})`, 'center', 600);
}

// --------------------------------------------------------------------- loop
let last = performance.now();
let acc = 0;
const STEP = 1 / 120;

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  noteFullscreenHint(dt);
  pollGamepad();
  if (pad.startEdge) {
    pad.startEdge = false;
    togglePause();
  }
  acc += dt;
  while (acc >= STEP) {
    update(STEP);
    pressed.clear();
    acc -= STEP;
  }
  draw();
  requestAnimationFrame(frame);
}

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
  canvas.style.width = `${W * scale}px`;
  canvas.style.height = `${H * scale}px`;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

const SHIPPED_LEVELS = JSON.parse(JSON.stringify(window.LEVELS));
const savedLevels = loadStore('ms-levels', null);
if (Array.isArray(savedLevels) && savedLevels.length) {
  window.LEVELS.length = 0;
  window.LEVELS.push(...savedLevels);
}

window.addEventListener('resize', resize);
for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) {
  document.addEventListener(ev, () => setTimeout(resize, 120));
}
resize();
loadLevel(0);
requestAnimationFrame(frame);
window.__ms = { game, cat, human, LEVELS, touch, ensureAudio, togglePause, toggleFullscreen, requestFullscreen, fullscreenElement, boardState, startRun, shippedLevels: SHIPPED_LEVELS, apiBase: API_BASE, get bindings() { return bindings; }, get pad() { return pad; } };
