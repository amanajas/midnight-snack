# Publishing Midnight Snack

## GitHub Pages — yes, the game itself runs

The game is static: `index.html` + `levels.js` + `game.js` + `touch.js` +
`editor.js`. No build step, no server, no external assets. It was verified from a
subpath (`/midnight-snack/`), which is how a project site is served.

### Steps

1. Create a repository and put the contents of this folder at its root (or in
   `docs/`). Keep the relative paths: all scripts load by bare filename.
2. Commit `.nojekyll` (already here) so GitHub serves the files as-is.
3. Keep `scores.json` out of git — `.gitignore` already excludes it. It is
   runtime data for `server.py`.
4. Repository → **Settings → Pages** → *Deploy from a branch* → branch `main`,
   folder `/ (root)` (or `/docs`).
5. Open `https://<user>.github.io/<repo>/`.

### What works there

- Play, touch controls, gamepad, keyboard, the level editor and import/export.
- Daily and per-room boards in **local** mode (`this device`) — `localStorage`
  is per origin.
- Daily seeding, since it uses the device date.

### What does not work there

- `server.py`: GitHub Pages is static hosting and cannot run Python. The client
  tries `api/scores`, gets a 404, and falls back to the local board without an
  error (verified).
- Shared boards, therefore, need a separate backend.

## Shared boards on a static host

1. **Keep boards local.** Zero work; each visitor sees their own scores.
2. **Cloudflare Worker + KV** (ready to deploy in `worker/`). Steps:
   ```bash
   cd worker
   wrangler login
   wrangler kv namespace create SCORES
   # paste the id into wrangler.toml
   wrangler deploy
   ```
   Then set the Worker URL in `config.js` and redeploy Pages:
   ```js
   window.MS_API_BASE = 'https://midnight-snack-scores.<subdomain>.workers.dev';
   ```
   The Worker sends CORS headers; restrict them with `ALLOWED_ORIGIN`.
3. **A VPS with `server.py`.** Same API, same-origin if it also serves the game,
   or set `MS_API_BASE` and add CORS there.

`config.js` is read before the game starts. With it empty the client uses the
relative `api/scores` (works with `server.py`) and falls back to the local board
on a static host.

The leaderboard is client-reported and unauthenticated: do not treat it as
cheat-proof, and do not put secrets in the repository.

## Custom domain / HTTPS

GitHub Pages provides HTTPS on `*.github.io` and on a configured custom domain.
HTTPS matters for mobile browsers and for any future API calls; the game itself
needs no special headers.

## Updating

Push new files; Pages redeploys on the branch. If a browser holds an old
`game.js`, bump a query string in `index.html` or hard-reload.
