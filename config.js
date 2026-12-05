/* Midnight Snack — leaderboard API origin.
   Leave empty to use the same origin (server.py) or the local board.
   Set to your Worker URL (no trailing slash) for shared boards on a static host:
     window.MS_API_BASE = 'https://midnight-snack-scores.example.workers.dev';
   An injected value (window.MS_API_BASE set before this file) is kept. */
window.MS_API_BASE = window.MS_API_BASE || 'https://midnight-snack-scores.paperghosts.workers.dev';

/* Same-origin API (server.py). Unset = auto: off on file:// and *.github.io,
   on for localhost/LAN. Uncomment on a custom-domain static host: */
// window.MS_API_LOCAL = false;
