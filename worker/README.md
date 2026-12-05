# Shared leaderboard on Cloudflare Workers

The game's static files go on GitHub Pages; this Worker provides `/api/scores`
with KV storage. Free-tier friendly.

## Deploy

```bash
cd worker
npm install -g wrangler        # or npx wrangler
wrangler login
wrangler kv namespace create SCORES
# paste the returned id into wrangler.toml (kv_namespaces.id)
wrangler deploy
```

Wrangler prints the URL, e.g.
`https://midnight-snack-scores.<your-subdomain>.workers.dev`.

Point the game at it — edit `../config.js`:

```js
window.MS_API_BASE = 'https://midnight-snack-scores.<your-subdomain>.workers.dev';
```

Then redeploy the Pages site. Open the game: the board panel should say
**shared**.

## Restrict CORS (recommended)

By default the Worker answers with `Access-Control-Allow-Origin: *`. To limit it
to your game origin, add to `wrangler.toml` and redeploy:

```toml
[vars]
ALLOWED_ORIGIN = "https://yourname.github.io"
```

Multiple origins: comma separated.

## API

| Method | Path | Notes |
|---|---|---|
| `GET` | `/api/scores?board=room:The%20Kitchen` | top ten, sorted stars desc / time asc |
| `GET` | `/api/scores?board=day:2026-12-05` or `?date=2026-12-05` | daily board |
| `POST` | `/api/scores` | `{board,name,stars,time,lives}` |

Validation: board key must be `day:YYYY-MM-DD` or `room:<1–40 chars>`, name
sanitised to 16 characters, stars 0–18, time 0–3600, lives 0–9, body ≤ 4 KB,
30 posts/min per IP, 50 entries per board.

## Limits and security

- Scores are **client-reported**: anyone can POST a good score. This is a
  friendly board, not an anti-cheat system.
- KV is eventually consistent; two simultaneous submissions can overwrite each
  other. Fine at this scale. For strict ordering, move to D1 or a Durable Object.
- Rate-limit counters are KV writes (one per POST). Cloudflare free-tier KV write
  limits apply; for heavier traffic use D1 or a Durable Object.
- No secrets live in the game or the repository; the Worker only needs the KV
  binding.

## Local test

```bash
wrangler dev
# then point config.js at http://127.0.0.1:8787 and open the game
```
