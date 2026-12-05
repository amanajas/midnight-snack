# Midnight Snack — improvement plan

Ordered by payoff per hour. Each item names what it changes for the player and how
to tell it worked.

## Tier 1 — changes the game, not just the polish

### 1. A chase, not an instant catch (2–3 h) — DONE 2026-12-04
Today the alert bar hits 100 and you teleport back. That deletes the most fun
moment: the escape.

- At 100 the human enters `chase` for 4–6 s: he moves at 1.5× patrol speed and
  follows the cat's last seen position.
- He catches only on contact (distance < 26). Breaking line of sight for 1.5 s,
  hiding, or knocking an object resets him to `search`, then `patrol`.
- The catch still costs a life, but only when he actually reaches you.

**Acceptance:** scripted test drives alert to 100, verifies `human.state ===
'chase'`, moves the cat behind the sofa, verifies the state returns to `patrol`
without losing a life.

### 2. Jump on the furniture (4–6 h) — DONE 2026-12-04
A cat that cannot get on the counter is not a cat. This is the biggest fantasy gap.

- Add a `z` axis: `z`, `vz`, gravity; furniture gets `height`.
- Space becomes jump; pounce stays on the ground or becomes a leap from height.
- Landing on a counter/shelf gives a new route and a new risk (the human looks up
  only when close).
- Draw a soft drop shadow whose offset and size follow `z`.

**Acceptance:** the cat can reach the kitchen counter, the bookshelf, and the bed;
falling off costs no life; collision never leaves the cat inside furniture.

### 3. Two more ways to make noise (2 h) — DONE 2026-12-04
Vases are the only tool, so every room solves the same way.

- **Glass** — loud, lures the human for 5 s.
- **Books** — quiet, 1.5 s, but knocks a stack and blocks his path briefly.
- **Plant** — lures him and leaves dirt he slows down in.

**Acceptance:** each object type produces a different investigation duration and
is placed so at least one treat is easier with it than without.

### 4. A second threat with different senses (4 h) — DONE 2026-12-04
The human sees. Add something that hears.

- A **dog** asleep in the living room: wakes if the cat runs or knocks within
  range; barks and brings the human. Sneaking past is the only way.
- Alternative: a **Roomba** that patrols fixed lines and must be avoided, not
  distracted.

**Acceptance:** running past the dog wakes it; sneaking past does not.

## Tier 2 — feel and feedback — DONE 2026-12-04

- **Cat animation states:** crouch pose while sneaking (lower body, ears back),
  stretch on pounce, landing squash, tail lag. Currently the pose barely changes.
- **Footstep audio** scaled by speed, plus room tone; a meow variant per pounce.
- **Off-screen alert cue:** a directional chevron when the human is close but out
  of view, so the player is not ambushed by the camera.
- **Meta:** best time and lives per room in `localStorage`, room select, star
  rating (no knock / no catch / under 60 s).
- **Pause menu** with controls and mute, instead of a text overlay.
- **Accessibility:** reduced-motion toggle (no shake, no flash), colorblind-safe
  alert (shape + number), remappable keys, gamepad support.

## Tier 3 — content and replay — DONE 2026-12-04 (modifiers: 3, no daily seed)

- **Three more rooms**, one mechanic each: bathroom (wet floor = noisy), hallway
  (creaky boards), garden (open, no cover, a fox).
- **Random treat placement** from a validated set per room, so a room is not
  memorised in one run — plus a date-seeded **daily run** (D).
- **Challenge modifiers:** no knock, no leap, no hiding, swift human, one life —
  cycled with C before a run.
- **Level data in `levels.js`** (pure JSON assigned to `window.LEVELS`, because
  `fetch` of a .json file is blocked on `file://`) with
  `scripts/validate_levels.js` run by node — done.

## Technical debt worth paying

- The Playwright checks live in `/tmp/pw`; move them to `tests/` with a
  `npm test` script and keep the geometry validator there.
- `game.js` is one 1,100-line file. If Tier 1 lands, split into `levels.js`,
  `update.js`, `draw.js` — not before.
- `window.__ms` is a debug hook; keep it behind `?debug=1` for a shipped build.

## What I would do first

Everything on this list is done, including touch controls, the smarter-enemy
pass, daily and per-room leaderboards (with a Cloudflare Worker for static
hosting), the visual level editor and editor import. Possible next step: more
shipped rooms.
