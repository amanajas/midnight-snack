# Midnight Snack

A 2D stealth game about a cat burglar. Six rooms, one sleepy human with a
flashlight, five treats per room, and a cat flap that only opens when you have
them all.

Open `index.html` in a browser (double-click works; no server, no build, no
assets, no network). On a phone, open the same file or serve the folder and play
in landscape — the touch controls appear automatically and a portrait screen
asks you to rotate.

```bash
xdg-open index.html
```

## Controls

| Key (default) | Action |
|---|---|
| Arrows / WASD | Move |
| Shift (hold) | Sneak — slower, and harder to notice at a distance |
| Space | Leap — jump, with forward momentum when moving; land on counters, shelves and the fridge |
| E | Knock the nearest object (within reach): glass lures, books distract, plant spills |
| K (paused) | Rebind any of the seven actions (Backspace resets, Esc cancels) |
| Enter | Start / continue |
| Esc | Pause |
| R | Restart the room |
| M | Mute (sound and room tone) |
| V | Reduced motion (no shake, flash, pulse) |
| 1 – 6 | Start at any room (title screen) |
| Gamepad | Stick/D-pad move · A leap · B knock · X or LT sneak · Start pause |
| Touch | Left stick moves · LEAP · E · SNEAK (hold) · II pause; landscape only |
| C | Cycle the challenge (title screen): Standard, No knock, No leap, No hiding, Swift human, One life |
| D | Daily run — seeded by today's date (title screen) |

## How it plays

- **Five treats** per room. Walk over a treat to take it — you have to be on
  the floor; a treat is not collected mid-air or from a counter.
- **Furniture has height.** Leap onto counters, tables, the sofa, the shelf, the
  fridge. Each has a top height; the cat only collides with a piece while below
  its top, lands on it when descending over it, and falls off when walking past
  the edge. On top you are visible over the furniture that would otherwise block
  the human's line of sight.
- **The human** patrols with a flashlight cone and **pathfinds** around the
  furniture (A* on a 24 px grid, smoothed). Furniture blocks his sight; standing
  in the light fills the alert bar. At 100 he **chases**: he leads your velocity,
  cuts corners, and only takes a life on contact. Break line of sight for 1.4 s,
  hide, or knock something to shake him.
- **He hears you too.** Running within ~150 px for half a second, or landing
  hard nearby, sends him to investigate even if he never saw you. Sneaking is
  silent.
- **He searches like a hunter:** after losing you he walks a queue of points
  around your last seen position, including the nearest hiding spots — and if he
  suspects a hide (you vanished at high alert nearby), reaching it catches you.
- **He calls the dog.** Starting a chase within earshot wakes the dog, which then
  tracks your noise until it settles.
- **Three objects, three distractions:**
  - **Glass** — loud; he walks over and searches for 5 s.
  - **Books** — quiet; he stops and stares toward the sound for 2.5 s, without
    leaving his route.
  - **Plant** — he walks over for 3 s and leaves spilled soil that slows you for
    9 s.
- **Hide spots** (under the sofa, the armchair, the bed) make you invisible while
  you stand in them.
- **Noise floors:** wet tiles (bathroom) and creaky boards (hallway) betray a
  run. Walking or sneaking over them is silent; running sets the human on you.
- **The dog** (living room) sleeps through everything except noise. Running,
  landing hard, or knocking within ~240 px wakes him; a bark pulls the human to
  the dog and breaks a chase. Awake, he trots toward the last noise he heard and
  barks again if he gets close, then returns to his bed and sleeps. The garden's
  fox works the same way.
- **Treats are drawn from a validated pool** of eight spots per room, so the
  route changes between runs but every spot is reachable.
- **Challenges** (C on the title screen): Standard, No knock (E disabled), No
  leap, No hiding, Swift human (faster, wider cone), One life.
- **Daily run** (D): treat placement is seeded by the local date, so the same
  day gives the same six rooms for everyone. The best daily result (stars, time,
  lives) is stored in `localStorage` and shown on the title and win screens.
- **Boards:** every cleared room submits its own score (stars, time, lives) to a
  **per-room board**, keyed by the room name. `L` during the "Room cleared"
  overlay opens that board; `B` on the title opens the last room you cleared;
  `[`/`]` switch rooms; `D` jumps to the daily board. `L` on the title opens the
  daily board. Boards work from `localStorage` ("this device") and become shared
  through `server.py` or the Cloudflare Worker; set `window.MS_API_BASE` in
  `config.js` to point at the Worker. `N` changes your name.
- **The flap** unlocks at five treats. Reach it to clear the room. Each room is
  rated out of three stars: one for clearing, one for not being caught, one for
  finishing under 60 s. Best times and stars are kept in `localStorage`, and the
  title screen starts any room with 1–3.
- **Pause** (Esc) shows the controls and the sound / reduced-motion toggles.
  Bindings are stored in `localStorage` (`ms-keys`) and survive reloads.

## The rooms

1. **The Kitchen** — counter, island, fridge; glass, books and a plant; a slow patrol.
2. **The Living Room** — sofa and armchair to hide under, a bookshelf, three
   glass, books and a plant, a faster patrol.
3. **The Bedroom** — a bed to hide under, a chest, the fastest patrol and the
   widest cone.

## Files

```
index.html                 canvas + styles + touch overlay
levels.js                  the six rooms as data (window.LEVELS)
game.js                    AI, collision, rendering, synth audio, leaderboard
touch.js                   on-screen stick and buttons (coarse pointers only)
editor.js                  visual level editor (E on the title)
config.js                  window.MS_API_BASE — leaderboard API origin
worker/                    Cloudflare Worker + KV leaderboard (deploy guide inside)
server.py                  static server + /api/scores (optional, for shared boards)
scores.json                created on the first shared score (runtime data)
scripts/validate_levels.js geometry and treat-pool check (node, no browser)
```

## Level editor

Press **E** on the title screen. The editor works on the six rooms in
`levels.js` and shows a live validation verdict in the top right.

- **Palette:** Select, furniture (click again to cycle type), object (glass /
  books / plant), treat spot, patrol point, hide zone, wet floor, creaky boards,
  dog/fox, start.
- **Room:** click to place points; drag to create furniture and zones; Select
  then drag to move, drag the corner handle to resize; Delete removes; arrows
  nudge (Shift = 12 px).
- **Keys:** `S` save draft to this browser (also applied at startup), `X` export
  a `levels.js` download (and copy it), `P` playtest the current room, `B` back
  to the editor, `1–6` switch room, `T` rename, `R` reset to shipped levels,
  `Ctrl+Z` undo, `Esc` exit.
- The editor checks the same rules as `scripts/validate_levels.js`: five usable
  treat spots, all three object types, furniture and patrol points inside the
  room, start and dog out of furniture.
- **Import:** the Import button (or dropping a file on the window) accepts an
  exported `levels.js`, a bare JSON array, or a single level object. A full array
  replaces all rooms after confirmation; a single object replaces the current
  room. Values are normalised and clamped, structurally broken files are
  rejected with a message, and nothing changes until you press `S`.

Drafts live in `localStorage` (`ms-levels`); export replaces `levels.js` if you
want the edit to ship. Reset restores the six shipped rooms.

## Shared leaderboard

```bash
python3 server.py --port 8080                 # http://127.0.0.1:8080
python3 server.py --host 0.0.0.0 --port 8080  # phones on the same LAN
```

`GET /api/scores?board=room:The%20Kitchen` (or `day:YYYY-MM-DD`) returns the top
ten; `POST /api/scores` takes `{board,name,stars,time,lives}`. The older
`?date=` / `{date}` form still works and maps to `day:`. Scores are
**client-reported and unauthenticated**:
names are sanitised, payloads capped at 4 KB, values range-checked, posts limited
to 30/min per address, 50 entries per day and 120 days of history. Run it on a
trusted LAN only — do not expose it to the internet.

`window.__ms` exposes `{ game, cat, human, LEVELS }` for debugging and the
Playwright checks; it is not used by the game itself.

## Verified

Run headless in Chromium (Playwright) on 2026-12-04:

- title screen renders; Enter starts the run;
- leap: peak ~102 px, lands back on the floor; mounts the kitchen counter
  (z=46) and the fridge (z=72); walking off drops to the floor;
- dog: sneaking past keeps him asleep (noise 0); running past wakes him and the
  human switches to `investigate` at the dog; a knock near him wakes him, a knock
  far away does not; he sleeps again after ~6 s;
- feel pass: landing squash measured (0.31 after a 90 px drop), pause/resume,
  V persists reduced motion, a quick room clear awards 3 stars and writes the
  best time, and 1–6 starts the chosen room;
- tier 3: six rooms load and validate; treat sets differ between reloads; wet
  floor and creaky boards send the human to investigate; the garden spawns a
  fox; No knock blocks E, One life starts with 1; a six-room run reaches the win
  screen with 18 stars;
- controls: rebinding left to Z moves left and persists; Backspace restores the
  defaults; a mocked standard gamepad moves with the stick, leaps on A and
  pauses on Start;
- editor: opens from the title, adds a treat (8→9) and undoes it, creates a
  table by dragging, saves to `ms-levels`, survives a reload, playtests and
  returns with B, and exports `levels.js`;
- import: a two-room `levels.js` replaces the set and survives save/reload, a
  bad file leaves the editor untouched, a single-level JSON replaces only the
  current room, and the imported two-room game reaches the win screen with 6/6
  stars; Reset restores the six shipped rooms;
- shared boards: with `MS_API_BASE` pointing at a Worker (mock KV), a room clear
  POSTs cross-origin, the board shows *shared*, and the Worker returns the entry;
  without it, the same page falls back to *this device*;
- worker: GET/POST/OPTIONS, ranking, name sanitisation, 400 on bad boards and
  values, 413 on oversized bodies, 429 after 30 posts/min;
- leaderboard: API rejects bad boards, out-of-range values and oversized bodies,
  sanitises names, sorts top tens and keeps the `date` form working; a browser
  room clear POSTs to `room:The Kitchen`, `L` opens it, `]` switches rooms, `D`
  goes daily; `file://` runs fall back to the local board; the name prompt
  persists;
- enemies: the human paths around the kitchen table with zero sampled frames
  inside it; running behind him triggers `investigate`; a suspected hide is
  checked and catches the cat; a bark sends the dog toward the noise; a chase
  near the dog wakes it;
- touch (mobile emulation, 844×390 landscape): controls appear, tap starts,
  the stick drives analog movement, LEAP jumps, SNEAK holds, II pauses; the
  pause menu dims the play controls; portrait shows the rotate prompt; desktop
  hides the touch layer;
- daily: two fresh loads on the same date produce identical treat sets, while
  normal runs differ; a daily six-room run writes `ms-daily`;
- modifiers: all six cycle; No leap keeps the cat grounded on Space; Swift and
  No hiding set their flags;
- alert 100 → `chase` (no life lost); breaking line of sight → `search` → patrol;
  contact during a chase costs a life;
- glass → `investigate` (5 s), books → `listen` (2.5 s), plant → `investigate`
  (3 s) plus a soil patch that cuts movement to ~0.6×; leap cooldown and treat
  pickup still work;
- a full three-room run reaches the win screen;
- level geometry check: no treat, object or patrol waypoint sits inside furniture;
- no console or page errors.

Screenshot: `screenshot.png` (The Kitchen).
