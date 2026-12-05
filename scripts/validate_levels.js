#!/usr/bin/env node
/* Validate levels.js without a browser: geometry, treat pools, hazards, dog.
   Usage: node scripts/validate_levels.js */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOM = { l: 36, r: 924, t: 104, b: 566 };
const FLAP = { x: 900, y: 540 };
const file = path.join(__dirname, '..', 'levels.js');
const sandbox = { window: {} };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: file });
const LEVELS = sandbox.window.LEVELS;

const errors = [];
const inRect = (x, y, r) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h;
const inRoom = (x, y) => x > ROOM.l && x < ROOM.r && y > ROOM.t && y < ROOM.b;
const near = (a, b, d) => Math.hypot(a.x - b.x, a.y - b.y) <= d;

if (!Array.isArray(LEVELS) || LEVELS.length < 1 || LEVELS.length > 9) errors.push(`expected 1-9 levels, got ${LEVELS && LEVELS.length}`);

LEVELS.forEach((L, i) => {
  const where = `level ${i} (${L.name})`;
  if (!L.name) errors.push(`${where}: no name`);
  for (const f of L.furniture) {
    if (!inRoom(f.x, f.y) || !inRoom(f.x + f.w, f.y + f.h)) errors.push(`${where}: furniture ${f.type} outside room`);
    if (typeof f.elev !== 'number' || f.elev <= 0) errors.push(`${where}: furniture ${f.type} has no elev`);
  }
  for (const o of L.objects) {
    if (!inRoom(o.x, o.y)) errors.push(`${where}: object ${o.type} outside room`);
    if (L.furniture.some((f) => inRect(o.x, o.y, f))) errors.push(`${where}: object ${o.type} inside furniture`);
  }
  const types = L.objects.map((o) => o.type).sort().join(',');
  if (types !== 'books,glass,plant') errors.push(`${where}: objects are ${types}, expected books,glass,plant`);
  for (const p of L.patrol) {
    if (!inRoom(p.x, p.y)) errors.push(`${where}: patrol point outside room`);
    if (L.furniture.some((f) => inRect(p.x, p.y, f))) errors.push(`${where}: patrol point (${p.x},${p.y}) inside furniture`);
  }
  if (!inRoom(L.start.x, L.start.y)) errors.push(`${where}: start outside room`);
  if (L.furniture.some((f) => inRect(L.start.x, L.start.y, f))) errors.push(`${where}: start inside furniture`);
  for (const r of [...(L.hide || []), ...(L.noisy || [])]) {
    if (!inRoom(r.x, r.y) || !inRoom(r.x + r.w, r.y + r.h)) errors.push(`${where}: zone outside room`);
  }
  if (L.dog) {
    if (!inRoom(L.dog.x, L.dog.y)) errors.push(`${where}: dog outside room`);
    if (L.furniture.some((f) => inRect(L.dog.x, L.dog.y, f))) errors.push(`${where}: dog inside furniture`);
  }

  const usable = L.treatSpots.filter((t) => !L.furniture.some((f) => inRect(t.x, t.y, f))
    && !near(t, L.start, 50)
    && !near(t, FLAP, 70)
    && (!L.dog || !near(t, L.dog, 70)));
  if (L.treatSpots.length < 5) errors.push(`${where}: only ${L.treatSpots.length} treat spots`);
  if (usable.length < 5) errors.push(`${where}: only ${usable.length} usable treat spots (need 5)`);
  for (const t of L.treatSpots) {
    if (!inRoom(t.x, t.y)) errors.push(`${where}: treat spot (${t.x},${t.y}) outside room`);
  }
  if (!L.cone || typeof L.cone.half !== 'number' || typeof L.cone.range !== 'number') errors.push(`${where}: bad cone`);
});

if (errors.length) {
  console.error(`FAIL (${errors.length})`);
  for (const e of errors) console.error(' - ' + e);
  process.exit(1);
}
console.log(`OK: ${LEVELS.length} levels, ${LEVELS.map((L) => L.name).join(' | ')}`);
for (const [i, L] of LEVELS.entries()) {
  const usable = L.treatSpots.filter((t) => !L.furniture.some((f) => inRect(t.x, t.y, f))).length;
  console.log(`  ${i + 1}. ${L.name}: ${usable} treat spots, ${L.objects.length} objects, ${(L.noisy || []).length} noise zones${L.dog ? ', ' + (L.dog.kind || 'dog') : ''}`);
}
