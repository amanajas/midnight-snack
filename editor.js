/* Midnight Snack — visual level editor. Toggle with E on the title screen.
   Edits window.LEVELS in place, saves drafts to localStorage and can export a
   levels.js file. */
(() => {
  const api = window.__ms;
  if (!api) return;
  const LEVELS = api.LEVELS;
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const W = 960, H = 600;
  const ROOM = { l: 36, r: 924, t: 104, b: 566 };

  const FURNITURE = {
    counter: { w: 180, h: 60, elev: 46 }, table: { w: 180, h: 74, elev: 34 },
    fridge: { w: 96, h: 150, elev: 72 }, stool: { w: 80, h: 70, elev: 22 },
    sofa: { w: 240, h: 84, elev: 30 }, shelf: { w: 120, h: 170, elev: 64 },
    armchair: { w: 110, h: 84, elev: 28 }, bed: { w: 260, h: 160, elev: 26 },
    dresser: { w: 160, h: 70, elev: 40 }, stand: { w: 62, h: 62, elev: 38 },
    chest: { w: 122, h: 72, elev: 26 }, tub: { w: 220, h: 100, elev: 34 },
    sink: { w: 170, h: 70, elev: 44 }, toilet: { w: 60, h: 70, elev: 30 },
    basket: { w: 90, h: 70, elev: 24 }, console: { w: 160, h: 60, elev: 34 },
    rack: { w: 50, h: 50, elev: 60 }, bench: { w: 170, h: 60, elev: 28 },
    hedge: { w: 220, h: 50, elev: 40 }, shed: { w: 150, h: 110, elev: 50 },
    tree: { w: 60, h: 60, elev: 70 },
  };
  const FURNITURE_TYPES = Object.keys(FURNITURE);
  const OBJECT_TYPES = ['glass', 'books', 'plant'];
  const COLORS = {
    furniture: '#4a3a2c', hide: 'rgba(120,200,150,0.22)', wet: 'rgba(110,180,210,0.22)',
    creak: 'rgba(216,176,112,0.22)', treat: '#ffd479', object: '#8fd0c6',
    patrol: '#e7b264', dog: '#c47a3e', start: '#9fe0c0',
  };

  const view = { x: 16, y: 120, w: 928, h: 452 };
  const roomW = ROOM.r - ROOM.l, roomH = ROOM.b - ROOM.t;
  const scale = Math.min(view.w / roomW, view.h / roomH);
  const ox = view.x + (view.w - roomW * scale) / 2;
  const oy = view.y + (view.h - roomH * scale) / 2;

  const ed = {
    levels: [], index: 0, tool: 'select', furnitureType: 'counter', objectType: 'glass',
    selected: null, drag: null, undo: [], message: '', messageT: 0, buttons: [],
  };

  const clone = (v) => JSON.parse(JSON.stringify(v));
  const level = () => ed.levels[ed.index];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  const inRect = (x, y, r) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h;
  const inRoom = (x, y) => x > ROOM.l && x < ROOM.r && y > ROOM.t && y < ROOM.b;

  function toWorld(sx, sy) {
    return { x: ROOM.l + (sx - ox) / scale, y: ROOM.t + (sy - oy) / scale };
  }
  function toScreen(x, y) {
    return { x: ox + (x - ROOM.l) * scale, y: oy + (y - ROOM.t) * scale };
  }
  function logical(e) {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
  }

  function snapshot() {
    ed.undo.push(JSON.stringify(ed.levels));
    if (ed.undo.length > 40) ed.undo.shift();
  }

  function flash(text) {
    ed.message = text;
    ed.messageT = 2.2;
  }

  function open() {
    const draft = api.game && window.localStorage ? loadDraft() : null;
    ed.levels = clone(draft || LEVELS);
    ed.index = clamp(ed.index, 0, ed.levels.length - 1);
    ed.selected = null;
    ed.drag = null;
    ed.undo = [];
    ed.message = '';
    ed.tool = 'select';
  }

  function loadDraft() {
    try {
      const raw = localStorage.getItem('ms-levels');
      const parsed = raw ? JSON.parse(raw) : null;
      return Array.isArray(parsed) && parsed.length ? parsed : null;
    } catch { return null; }
  }

  function applyLevels() {
    LEVELS.length = 0;
    LEVELS.push(...clone(ed.levels));
  }

  function save() {
    try { localStorage.setItem('ms-levels', JSON.stringify(ed.levels)); } catch { /* ignore */ }
    applyLevels();
    flash('Saved to this browser');
  }

  function exportLevels() {
    const text = `window.LEVELS = ${JSON.stringify(ed.levels, null, 2)};\n`;
    const blob = new Blob([text], { type: 'text/javascript' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'levels.js';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    if (navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
    flash('Exported levels.js');
  }

  function playtest() {
    applyLevels();
    api.startRun(ed.index);
    api.game.playtest = true;
  }

  function exitEditor() {
    applyLevels();
    api.game.playtest = false;
    api.game.mode = 'title';
  }

  function validateLevel(L) {
    const errs = [];
    const usable = (L.treatSpots || []).filter((t) => !L.furniture.some((f) => inRect(t.x, t.y, f))
      && dist(t.x, t.y, L.start.x, L.start.y) > 50
      && dist(t.x, t.y, 900, 540) > 70
      && (!L.dog || dist(t.x, t.y, L.dog.x, L.dog.y) > 70));
    if (usable.length < 5) errs.push(`need 5 usable treats (${usable.length})`);
    const types = new Set((L.objects || []).map((o) => o.type));
    if (types.size !== 3) errs.push('objects: glass, books, plant');
    if (L.furniture.some((f) => !inRoom(f.x, f.y) || !inRoom(f.x + f.w, f.y + f.h))) errs.push('furniture outside room');
    if ((L.patrol || []).some((p) => L.furniture.some((f) => inRect(p.x, p.y, f)))) errs.push('patrol point inside furniture');
    if (L.furniture.some((f) => inRect(L.start.x, L.start.y, f))) errs.push('start inside furniture');
    if (L.dog && L.furniture.some((f) => inRect(L.dog.x, L.dog.y, f))) errs.push('dog inside furniture');
    return errs;
  }

  // ------------------------------------------------------------------ input
  function buttonRect(i, row) {
    const widths = row === 0
      ? [76, 112, 108, 62, 70, 56, 52, 58, 56, 58]
      : [70, 78, 80, 64, 68, 86, 78, 84, 76, 58];
    const labels0 = ['Select', `Furn: ${ed.furnitureType}`, `Obj: ${ed.objectType}`, 'Treat', 'Patrol', 'Hide', 'Wet', 'Creak', 'Dog', 'Start'];
    const labels1 = ['Save', 'Export', 'Play (P)', 'Undo', 'Reset', '◀ Level', 'Level ▶', 'Rename', 'Import', 'Exit'];
    const y = row === 0 ? 44 : 82;
    const h = row === 0 ? 32 : 28;
    let x = 16;
    for (let k = 0; k < i; k++) x += widths[k] + 6;
    return { x, y, w: widths[i], h, label: (row === 0 ? labels0 : labels1)[i] };
  }

  function buildButtons() {
    ed.buttons = [];
    for (let i = 0; i < 10; i++) ed.buttons.push({ ...buttonRect(i, 0), act: () => palette(i) });
    for (let i = 0; i < 10; i++) ed.buttons.push({ ...buttonRect(i, 1), act: () => action(i) });
  }

  function palette(i) {
    const tools = ['select', 'furniture', 'object', 'treat', 'patrol', 'hide', 'wet', 'creak', 'dog', 'start'];
    const tool = tools[i];
    if (tool === 'furniture' && ed.tool === 'furniture') {
      const k = FURNITURE_TYPES.indexOf(ed.furnitureType);
      ed.furnitureType = FURNITURE_TYPES[(k + 1) % FURNITURE_TYPES.length];
      return;
    }
    if (tool === 'object' && ed.tool === 'object') {
      const k = OBJECT_TYPES.indexOf(ed.objectType);
      ed.objectType = OBJECT_TYPES[(k + 1) % OBJECT_TYPES.length];
      return;
    }
    ed.tool = tool;
    ed.selected = null;
  }

  function action(i) {
    if (i === 0) save();
    else if (i === 1) exportLevels();
    else if (i === 2) playtest();
    else if (i === 3) undo();
    else if (i === 4) reset();
    else if (i === 5) switchLevel(-1);
    else if (i === 6) switchLevel(1);
    else if (i === 7) rename();
    else if (i === 8) importLevels();
    else if (i === 9) exitEditor();
  }

  function undo() {
    const prev = ed.undo.pop();
    if (!prev) { flash('Nothing to undo'); return; }
    ed.levels = JSON.parse(prev);
    ed.selected = null;
    flash('Undone');
  }

  function reset() {
    if (!window.confirm('Reset all six levels to the shipped versions?')) return;
    ed.levels = clone(api.shippedLevels);
    ed.selected = null;
    flash('Reset to shipped levels');
  }

  function switchLevel(dir) {
    ed.index = (ed.index + dir + ed.levels.length) % ed.levels.length;
    ed.selected = null;
    ed.drag = null;
  }

  function num(v, fallback) {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  function color(v, fallback) {
    return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;
  }

  function point(raw, fallback) {
    const p = raw && typeof raw === 'object' ? raw : {};
    return {
      x: clamp(num(p.x, fallback.x), ROOM.l + 4, ROOM.r - 4),
      y: clamp(num(p.y, fallback.y), ROOM.t + 4, ROOM.b - 4),
    };
  }

  function rect(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    return {
      x: clamp(num(r.x, ROOM.l + 20), ROOM.l, ROOM.r - 24),
      y: clamp(num(r.y, ROOM.t + 20), ROOM.t, ROOM.b - 20),
      w: Math.max(20, Math.min(num(r.w, 80), ROOM.r - ROOM.l)),
      h: Math.max(16, Math.min(num(r.h, 40), ROOM.b - ROOM.t)),
    };
  }

  function normalizeLevel(raw, i) {
    if (!raw || typeof raw !== 'object') throw new Error(`level ${i + 1} is not an object`);
    const furniture = (Array.isArray(raw.furniture) ? raw.furniture : []).map((f) => {
      const r = rect(f);
      return { ...r, type: String(f.type || 'table').slice(0, 16), elev: clamp(num(f.elev, 30), 4, 200) };
    });
    const startRaw = raw.start && typeof raw.start === 'object' ? raw.start : null;
    if (!startRaw) throw new Error(`level ${i + 1} has no start`);
    const start = { x: num(startRaw.x, NaN), y: num(startRaw.y, NaN) };
    if (!Number.isFinite(start.x) || !Number.isFinite(start.y)) throw new Error(`level ${i + 1} start is not numeric`);
    if (!inRoom(start.x, start.y)) throw new Error(`level ${i + 1} start is outside the room`);
    const patrol = (Array.isArray(raw.patrol) ? raw.patrol : []).map((p) => point(p, { x: ROOM.l + 40, y: ROOM.b - 40 }));
    if (!patrol.length) throw new Error(`level ${i + 1} needs at least one patrol point`);
    const coneRaw = raw.cone && typeof raw.cone === 'object' ? raw.cone : {};
    const cone = {
      half: clamp(num(coneRaw.half, 0.48), 0.1, 1.4),
      range: clamp(num(coneRaw.range, 320), 80, 600),
      speed: clamp(num(coneRaw.speed, 90), 20, 300),
    };
    return {
      name: String(raw.name || `Imported ${i + 1}`).slice(0, 32),
      floor: color(raw.floor, '#33291f'),
      wall: color(raw.wall, '#211a15'),
      accent: color(raw.accent, '#e7b264'),
      lamps: (Array.isArray(raw.lamps) ? raw.lamps : []).map((l) => ({
        x: clamp(num(l.x, ROOM.l + 100), ROOM.l, ROOM.r),
        y: clamp(num(l.y, ROOM.t + 100), ROOM.t, ROOM.b),
        r: clamp(num(l.r, 200), 40, 600),
      })),
      furniture,
      hide: (Array.isArray(raw.hide) ? raw.hide : []).map(rect),
      noisy: (Array.isArray(raw.noisy) ? raw.noisy : []).map((n) => ({
        ...rect(n),
        type: n.type === 'creak' ? 'creak' : 'wet',
      })),
      treatSpots: (Array.isArray(raw.treatSpots) ? raw.treatSpots : []).map((t) => point(t, { x: ROOM.l + 60, y: ROOM.b - 60 })),
      objects: (Array.isArray(raw.objects) ? raw.objects : []).map((o) => ({
        ...point(o, { x: ROOM.l + 80, y: ROOM.t + 80 }),
        type: OBJECT_TYPES.includes(o.type) ? o.type : 'glass',
      })),
      patrol,
      cone,
      start,
      rug: raw.rug && typeof raw.rug === 'object' ? rect(raw.rug) : undefined,
      dog: raw.dog && typeof raw.dog === 'object'
        ? { ...point(raw.dog, { x: ROOM.l + 100, y: ROOM.b - 100 }), kind: raw.dog.kind === 'fox' ? 'fox' : 'dog' }
        : undefined,
    };
  }

  function parseLevelsFile(text) {
    let data;
    const trimmed = String(text).replace(/^\uFEFF/, '').trim();
    try {
      data = JSON.parse(trimmed);
    } catch {
      const body = trimmed.replace(/^window\.LEVELS\s*=\s*/, '').replace(/;\s*$/, '');
      data = JSON.parse(body);
    }
    const single = !Array.isArray(data);
    const list = single ? [data] : data;
    if (!list.length) throw new Error('no levels found');
    if (list.length > 9) throw new Error('at most 9 levels');
    return { levels: list.map((raw, i) => normalizeLevel(raw, i)), single };
  }

  function importLevels() {
    const input = document.getElementById('import-file');
    if (!input) { flash('Import input missing'); return; }
    input.value = '';
    input.click();
  }

  function handleImportFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const { levels, single } = parseLevelsFile(String(reader.result));
        if (single) {
          if (!window.confirm(`Replace "${level().name}" with the imported level?`)) return;
          snapshot();
          ed.levels[ed.index] = levels[0];
          flash('Imported 1 level — press S to save');
        } else {
          if (!window.confirm(`Replace ${ed.levels.length} levels with ${levels.length} imported levels?`)) return;
          snapshot();
          ed.levels = levels;
          ed.index = 0;
          flash(`Imported ${levels.length} levels — press S to save`);
        }
        ed.selected = null;
        ed.drag = null;
      } catch (err) {
        flash(`Import failed: ${err.message}`);
      }
    };
    reader.onerror = () => flash('Import failed: could not read the file');
    reader.readAsText(file);
  }

  function rename() {
    const next = window.prompt('Level name', level().name);
    if (next === null) return;
    const clean = String(next).trim().slice(0, 32);
    if (!clean) return;
    snapshot();
    level().name = clean;
  }

  function hitTest(w) {
    const L = level();
    for (let i = L.furniture.length - 1; i >= 0; i--) if (inRect(w.x, w.y, L.furniture[i])) return { kind: 'furniture', i };
    for (let i = (L.objects || []).length - 1; i >= 0; i--) if (dist(w.x, w.y, L.objects[i].x, L.objects[i].y) < 16) return { kind: 'object', i };
    for (let i = (L.treatSpots || []).length - 1; i >= 0; i--) if (dist(w.x, w.y, L.treatSpots[i].x, L.treatSpots[i].y) < 14) return { kind: 'treat', i };
    for (let i = (L.patrol || []).length - 1; i >= 0; i--) if (dist(w.x, w.y, L.patrol[i].x, L.patrol[i].y) < 14) return { kind: 'patrol', i };
    for (let i = (L.hide || []).length - 1; i >= 0; i--) if (inRect(w.x, w.y, L.hide[i])) return { kind: 'hide', i };
    for (let i = (L.noisy || []).length - 1; i >= 0; i--) if (inRect(w.x, w.y, L.noisy[i])) return { kind: 'noisy', i };
    if (L.dog && dist(w.x, w.y, L.dog.x, L.dog.y) < 24) return { kind: 'dog' };
    if (dist(w.x, w.y, L.start.x, L.start.y) < 18) return { kind: 'start' };
    return null;
  }

  function itemAt(sel) {
    const L = level();
    switch (sel.kind) {
      case 'furniture': return L.furniture[sel.i];
      case 'object': return L.objects[sel.i];
      case 'treat': return L.treatSpots[sel.i];
      case 'patrol': return L.patrol[sel.i];
      case 'hide': return L.hide[sel.i];
      case 'noisy': return L.noisy[sel.i];
      case 'dog': return L.dog;
      case 'start': return L.start;
      default: return null;
    }
  }

  function removeSelected() {
    if (!ed.selected) return;
    const sel = ed.selected;
    if (sel.kind === 'start') { flash('Start cannot be deleted'); return; }
    const L = level();
    snapshot();
    if (sel.kind === 'furniture') L.furniture.splice(sel.i, 1);
    else if (sel.kind === 'object') L.objects.splice(sel.i, 1);
    else if (sel.kind === 'treat') L.treatSpots.splice(sel.i, 1);
    else if (sel.kind === 'patrol') L.patrol.splice(sel.i, 1);
    else if (sel.kind === 'hide') L.hide.splice(sel.i, 1);
    else if (sel.kind === 'noisy') L.noisy.splice(sel.i, 1);
    else if (sel.kind === 'dog') L.dog = null;
    ed.selected = null;
    flash('Deleted');
  }

  function snap(v) { return Math.round(v / 12) * 12; }

  function onDown(e) {
    if (api.game.mode !== 'editor') return;
    const p = logical(e);
    for (const b of ed.buttons) {
      if (inRect(p.x, p.y, b)) { b.act(); return; }
    }
    if (p.x < ox || p.x > ox + roomW * scale || p.y < oy || p.y > oy + roomH * scale) return;
    const w = toWorld(p.x, p.y);
    w.x = clamp(w.x, ROOM.l + 6, ROOM.r - 6);
    w.y = clamp(w.y, ROOM.t + 6, ROOM.b - 6);
    const L = level();

    if (ed.tool === 'select') {
      const hit = hitTest(w);
      ed.selected = hit;
      if (!hit) return;
      snapshot();
      const item = itemAt(hit);
      if (hit.kind === 'furniture' && Math.abs(w.x - (item.x + item.w)) < 18 && Math.abs(w.y - (item.y + item.h)) < 18) {
        ed.drag = { mode: 'resize', sx: w.x, sy: w.y, w0: item.w, h0: item.h };
      } else {
        ed.drag = { mode: 'move', sx: w.x, sy: w.y, x0: item.x, y0: item.y };
      }
      return;
    }

    if (ed.tool === 'treat') {
      snapshot();
      L.treatSpots.push({ x: snap(w.x), y: snap(w.y) });
      flash('Treat spot added');
      return;
    }
    if (ed.tool === 'patrol') {
      snapshot();
      L.patrol.push({ x: snap(w.x), y: snap(w.y) });
      return;
    }
    if (ed.tool === 'object') {
      snapshot();
      L.objects.push({ x: snap(w.x), y: snap(w.y), type: ed.objectType });
      return;
    }
    if (ed.tool === 'dog') {
      snapshot();
      L.dog = { x: snap(w.x), y: snap(w.y), kind: L.dog ? (L.dog.kind === 'fox' ? 'dog' : 'fox') : 'dog' };
      flash(`Dog set (${L.dog.kind})`);
      return;
    }
    if (ed.tool === 'start') {
      snapshot();
      L.start = { x: snap(w.x), y: snap(w.y) };
      return;
    }
    if (ed.tool === 'furniture' || ed.tool === 'hide' || ed.tool === 'wet' || ed.tool === 'creak') {
      ed.drag = { mode: 'create', tool: ed.tool, x0: w.x, y0: w.y, x1: w.x, y1: w.y };
    }
  }

  function onMove(e) {
    if (api.game.mode !== 'editor' || !ed.drag) return;
    const p = logical(e);
    const w = toWorld(p.x, p.y);
    const d = ed.drag;
    if (d.mode === 'move') {
      const item = itemAt(ed.selected);
      if (!item) return;
      item.x = snap(d.x0 + (w.x - d.sx));
      item.y = snap(d.y0 + (w.y - d.sy));
    } else if (d.mode === 'resize') {
      const item = itemAt(ed.selected);
      if (!item) return;
      item.w = Math.max(30, snap(d.w0 + (w.x - d.sx)));
      item.h = Math.max(20, snap(d.h0 + (w.y - d.sy)));
    } else if (d.mode === 'create') {
      d.x1 = w.x;
      d.y1 = w.y;
    }
  }

  function onUp() {
    if (api.game.mode !== 'editor' || !ed.drag) return;
    const d = ed.drag;
    ed.drag = null;
    if (d.mode !== 'create') return;
    const x = Math.min(d.x0, d.x1), y = Math.min(d.y0, d.y1);
    const w = Math.abs(d.x1 - d.x0), h = Math.abs(d.y1 - d.y0);
    snapshot();
    const L = level();
    if (d.tool === 'furniture') {
      const def = FURNITURE[ed.furnitureType];
      const fw = w < 24 ? def.w : w, fh = h < 20 ? def.h : h;
      L.furniture.push({ x: snap(x), y: snap(y), w: snap(fw), h: snap(fh), type: ed.furnitureType, elev: def.elev });
      flash(`${ed.furnitureType} added`);
    } else if (d.tool === 'hide') {
      L.hide.push({ x: snap(x), y: snap(y), w: Math.max(24, snap(w)), h: Math.max(20, snap(h)) });
    } else {
      L.noisy.push({ x: snap(x), y: snap(y), w: Math.max(24, snap(w)), h: Math.max(20, snap(h)), type: d.tool === 'wet' ? 'wet' : 'creak' });
    }
  }

  function key(e) {
    const k = e.key;
    if (k === 'Escape') { applyLevels(); api.game.mode = 'title'; return; }
    if (k === 's' || k === 'S') { save(); return; }
    if (k === 'x' || k === 'X') { exportLevels(); return; }
    if (k === 'p' || k === 'P') { playtest(); return; }
    if ((k === 'z' || k === 'Z') && (e.ctrlKey || e.metaKey)) { undo(); e.preventDefault(); return; }
    if (k === 'Delete' || k === 'Backspace') { removeSelected(); e.preventDefault(); return; }
    if (k === 'r' || k === 'R') { reset(); return; }
    if (k === 't' || k === 'T') { rename(); return; }
    if (k >= '1' && k <= String(ed.levels.length)) { ed.index = Number(k) - 1; ed.selected = null; return; }
    if (k === '[') { switchLevel(-1); return; }
    if (k === ']') { switchLevel(1); return; }
    if (k.startsWith('Arrow') && ed.selected) {
      const item = itemAt(ed.selected);
      if (item) {
        const step = e.shiftKey ? 12 : 2;
        if (k === 'ArrowLeft') item.x -= step;
        if (k === 'ArrowRight') item.x += step;
        if (k === 'ArrowUp') item.y -= step;
        if (k === 'ArrowDown') item.y += step;
        e.preventDefault();
      }
    }
  }

  // ------------------------------------------------------------------- draw
  function draw() {
    window.__editorView.m = ctx.getTransform();
    buildButtons();
    ctx.fillStyle = '#121014';
    ctx.fillRect(0, 0, W, H);
    text('LEVEL EDITOR', 16, 22, 18, '#f7f0e2', 'left', 800);
    const L = level();
    text(`${ed.index + 1}/${ed.levels.length}  ${L.name}`, 180, 22, 15, 'rgba(247,240,226,0.8)', 'left', 600);
    const errs = validateLevel(L);
    text(errs.length ? errs[0] : 'OK', W - 16, 22, 13, errs.length ? '#ff8a7a' : '#8fe3a8', 'right', 700);

    for (const b of ed.buttons) {
      const active = b.label.startsWith('Furn') ? ed.tool === 'furniture'
        : b.label.startsWith('Obj') ? ed.tool === 'object'
          : b.label === 'Select' ? ed.tool === 'select'
            : ['Treat', 'Patrol', 'Hide', 'Wet', 'Creak', 'Dog', 'Start'].includes(b.label) && ed.tool === b.label.toLowerCase();
      ctx.fillStyle = active ? 'rgba(255,212,121,0.22)' : 'rgba(255,255,255,0.06)';
      roundRect(b.x, b.y, b.w, b.h, 6);
      ctx.fill();
      ctx.strokeStyle = active ? 'rgba(255,212,121,0.5)' : 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      ctx.stroke();
      text(b.label, b.x + b.w / 2, b.y + b.h / 2, 10, active ? '#ffd479' : 'rgba(247,240,226,0.8)', 'center', 600);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(view.x, view.y, view.w, view.h);
    ctx.clip();
    ctx.translate(ox - ROOM.l * scale, oy - ROOM.t * scale);
    ctx.scale(scale, scale);

    ctx.fillStyle = '#1b1a1f';
    ctx.fillRect(ROOM.l, ROOM.t, roomW, roomH);
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    for (let x = ROOM.l; x <= ROOM.r; x += 24) {
      ctx.beginPath(); ctx.moveTo(x, ROOM.t); ctx.lineTo(x, ROOM.b); ctx.stroke();
    }
    for (let y = ROOM.t; y <= ROOM.b; y += 24) {
      ctx.beginPath(); ctx.moveTo(ROOM.l, y); ctx.lineTo(ROOM.r, y); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.strokeRect(ROOM.l, ROOM.t, roomW, roomH);

    for (const h of L.hide || []) { ctx.fillStyle = COLORS.hide; ctx.fillRect(h.x, h.y, h.w, h.h); }
    for (const n of L.noisy || []) {
      ctx.fillStyle = n.type === 'wet' ? COLORS.wet : COLORS.creak;
      ctx.fillRect(n.x, n.y, n.w, n.h);
      text(n.type, n.x + 6, n.y + 12, 9, 'rgba(255,255,255,0.5)', 'left', 600);
    }
    for (const f of L.furniture) {
      ctx.fillStyle = COLORS.furniture;
      ctx.fillRect(f.x, f.y, f.w, f.h);
      ctx.strokeStyle = 'rgba(255,255,255,0.2)';
      ctx.strokeRect(f.x, f.y, f.w, f.h);
      text(`${f.type} ${f.elev}`, f.x + 6, f.y + 13, 10, 'rgba(255,255,255,0.65)', 'left', 600);
    }
    for (const t of L.treatSpots) {
      ctx.fillStyle = COLORS.treat;
      ctx.beginPath(); ctx.arc(t.x, t.y, 6, 0, Math.PI * 2); ctx.fill();
    }
    for (const o of L.objects) {
      ctx.fillStyle = COLORS.object;
      ctx.fillRect(o.x - 6, o.y - 6, 12, 12);
      text(o.type[0].toUpperCase(), o.x, o.y, 8, '#121014', 'center', 800);
    }
    if ((L.patrol || []).length) {
      ctx.strokeStyle = 'rgba(231,178,100,0.5)';
      ctx.beginPath();
      L.patrol.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
      ctx.stroke();
      L.patrol.forEach((p, i) => {
        ctx.fillStyle = COLORS.patrol;
        ctx.beginPath(); ctx.arc(p.x, p.y, 9, 0, Math.PI * 2); ctx.fill();
        text(String(i + 1), p.x, p.y, 9, '#121014', 'center', 800);
      });
    }
    if (L.dog) {
      ctx.fillStyle = COLORS.dog;
      ctx.beginPath(); ctx.arc(L.dog.x, L.dog.y, 15, 0, Math.PI * 2); ctx.fill();
      text(L.dog.kind === 'fox' ? 'F' : 'D', L.dog.x, L.dog.y, 12, '#121014', 'center', 800);
    }
    ctx.fillStyle = COLORS.start;
    ctx.beginPath(); ctx.arc(L.start.x, L.start.y, 13, 0, Math.PI * 2); ctx.fill();
    text('S', L.start.x, L.start.y, 11, '#121014', 'center', 800);
    ctx.fillStyle = 'rgba(143,208,198,0.8)';
    ctx.fillRect(900 - 22, 540 - 18, 44, 36);
    text('flap', 900, 540, 8, '#121014', 'center', 700);

    if (ed.selected) {
      const item = itemAt(ed.selected);
      if (item) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2 / scale;
        if ('w' in item) ctx.strokeRect(item.x, item.y, item.w, item.h);
        else { ctx.beginPath(); ctx.arc(item.x, item.y, 16, 0, Math.PI * 2); ctx.stroke(); }
        if ('w' in item) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(item.x + item.w - 4, item.y + item.h - 4, 8, 8);
        }
      }
    }

    if (ed.drag && ed.drag.mode === 'create') {
      const d = ed.drag;
      const x = Math.min(d.x0, d.x1), y = Math.min(d.y0, d.y1);
      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      ctx.fillRect(x, y, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
    }

    ctx.restore();

    if (ed.messageT > 0) {
      text(ed.message, W / 2, H - 16, 12, 'rgba(255,212,121,0.85)', 'center', 600);
    } else {
      text('Click palette · Furn/Obj again cycles type · drag in room · Del remove · Ctrl+Z undo · S save · X export · P playtest · Esc exit',
        W / 2, H - 16, 11, 'rgba(247,240,226,0.4)', 'center', 500);
    }
  }

  function text(str, x, y, size, color, align = 'left', weight = 600) {
    ctx.font = `${weight} ${size}px ui-rounded, "Segoe UI", system-ui, sans-serif`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y);
  }

  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  const importInput = document.getElementById('import-file');
  if (importInput) importInput.addEventListener('change', () => handleImportFile(importInput.files && importInput.files[0]));

  window.addEventListener('dragover', (e) => { if (api.game.mode === 'editor') e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    if (api.game.mode !== 'editor') return;
    e.preventDefault();
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) handleImportFile(file);
  });

  window.__editor = { open, draw, key };
  window.__editorState = ed;
  window.__editorView = { view, ox, oy, scale };
})();
