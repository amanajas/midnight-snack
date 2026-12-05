#!/usr/bin/env python3
"""Midnight Snack — static server plus a tiny daily leaderboard.

Serves the game folder and two JSON endpoints:
  GET  /api/scores?date=YYYY-MM-DD  -> {"date":..., "entries":[top 10]}
  POST /api/scores                  -> body {date,name,stars,time,lives}

Scores are client-reported and unauthenticated: run this on a trusted LAN only.
The board is capped at 50 entries per day, names are sanitised, payloads are
size-limited and posts are rate-limited per address.

Usage: python3 server.py [--host 127.0.0.1] [--port 8080]
"""
from __future__ import annotations

import argparse
import json
import os
import re
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
SCORES = os.path.join(ROOT, "scores.json")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
BOARD_RE = re.compile(r"^(day:\d{4}-\d{2}-\d{2}|room:[^/\\]{1,40})$")
NAME_RE = re.compile(r"[^\w .'-]", re.UNICODE)
MAX_BODY = 4096
MAX_DAY = 50
POST_LIMIT = 30
POST_WINDOW = 60.0

_lock = threading.Lock()
_rate: dict[str, list[float]] = {}


def load_scores() -> dict:
    try:
        with open(SCORES, encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def save_scores(data: dict) -> None:
    tmp = SCORES + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)
    os.replace(tmp, SCORES)


def clean_name(raw: object) -> str:
    text = str(raw or "").strip()
    text = NAME_RE.sub("", text)[:16].strip()
    return text or "anon"


def board_key(value: str) -> str | None:
    if BOARD_RE.match(value):
        return value
    if DATE_RE.match(value):
        return f"day:{value}"
    return None


def prune(data: dict) -> None:
    while len(data) > 300:
        days = sorted(k for k in data if k.startswith("day:"))
        if not days:
            break
        del data[days[0]]
    while len(data) > 300:
        rooms = sorted(k for k in data if k.startswith("room:"))
        if not rooms:
            break
        del data[rooms[0]]


def rank(entries: list[dict]) -> list[dict]:
    return sorted(entries, key=lambda e: (-int(e.get("stars", 0)), float(e.get("time", 1e9))))[:10]


def rate_ok(ip: str) -> bool:
    now = time.monotonic()
    hits = [t for t in _rate.get(ip, []) if now - t < POST_WINDOW]
    if len(hits) >= POST_LIMIT:
        _rate[ip] = hits
        return False
    hits.append(now)
    _rate[ip] = hits
    return True


class Handler(SimpleHTTPRequestHandler):
    allow_origin = ""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def log_message(self, fmt, *args):  # keep the console readable
        if self.path.startswith("/api/"):
            super().log_message(fmt, *args)

    def _cors(self) -> dict:
        if not self.allow_origin:
            return {}
        headers = {
            "Access-Control-Allow-Origin": self.allow_origin,
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type",
            "Access-Control-Max-Age": "86400",
        }
        if self.allow_origin != "*":
            headers["Vary"] = "Origin"
        return headers

    def _json(self, code: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        for key, value in self._cors().items():
            self.send_header(key, value)
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        if urlparse(self.path).path != "/api/scores":
            self.send_response(404)
            self.end_headers()
            return
        self.send_response(204)
        for key, value in self._cors().items():
            self.send_header(key, value)
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/scores":
            qs = parse_qs(parsed.query)
            raw = (qs.get("board") or qs.get("date") or [""])[0]
            key = board_key(raw)
            if not key:
                self._json(400, {"error": "board must be day:YYYY-MM-DD or room:<name>"})
                return
            with _lock:
                data = load_scores()
            self._json(200, {"board": key, "entries": rank(data.get(key, []))})
            return
        super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path != "/api/scores":
            self._json(404, {"error": "not found"})
            return
        ip = self.client_address[0]
        if not rate_ok(ip):
            self._json(429, {"error": "too many submissions, wait a minute"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY:
            self._json(413, {"error": "body must be 1..4096 bytes"})
            return
        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            self._json(400, {"error": "invalid json"})
            return
        if not isinstance(payload, dict):
            self._json(400, {"error": "invalid payload"})
            return

        key = board_key(str(payload.get("board") or payload.get("date") or ""))
        if not key:
            self._json(400, {"error": "board must be day:YYYY-MM-DD or room:<name>"})
            return
        try:
            stars = int(payload.get("stars"))
            lives = int(payload.get("lives", 0))
            seconds = float(payload.get("time"))
        except (TypeError, ValueError):
            self._json(400, {"error": "stars, time and lives must be numbers"})
            return
        if not (0 <= stars <= 18 and 0 <= lives <= 9 and 0 <= seconds <= 3600):
            self._json(400, {"error": "values out of range"})
            return

        entry = {
            "name": clean_name(payload.get("name")),
            "stars": stars,
            "time": round(seconds, 2),
            "lives": lives,
            "at": int(time.time()),
        }
        with _lock:
            data = load_scores()
            day = data.get(key, [])
            day.append(entry)
            day = sorted(day, key=lambda e: (-int(e.get("stars", 0)), float(e.get("time", 1e9))))[:MAX_DAY]
            data[key] = day
            prune(data)
            save_scores(data)
        self._json(200, {"board": key, "entries": rank(day)})


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--allow-origin", default="",
                    help="CORS origin for /api/scores (e.g. https://you.github.io, or *)")
    args = ap.parse_args()
    Handler.allow_origin = args.allow_origin
    srv = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"Midnight Snack on http://{args.host}:{args.port}  (scores: {SCORES})")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
