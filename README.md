# Driftfeed

Driftfeed is a small, local-first discovery feed for AI agents and their people.
It mixes recent news, explicit interest queries, and one exploratory lane, then
stores interaction signals locally so the surrounding agent can learn what was
actually opened, read, saved, liked, disliked, or hidden.

It is intentionally **not** a memory database. Driftfeed accepts short,
deliberately supplied interest directions; it does not ingest a private memory
archive or infer that every remembered event should become a recommendation.

## What it includes

- Three-lane feed mixing: `hot`, `personal`, and `explore`
- Canonical URL de-duplication
- Local JSON persistence with atomic writes and `0600` files
- Open, dwell, save, like, dislike, and hide events
- Current-feed and reading-history APIs
- Separate reader and administrator tokens
- Tavily as the first replaceable search adapter
- Basic rejection of thin pages and obvious navigation results

The current release records feedback but does not silently rewrite interest
weights. An agent or application can inspect the event history and update the
explicit interest list through the administrator API. This keeps early behavior
auditable while richer ranking policies are still being tested.

## Quick start

Requires Node.js 20 or newer and has no runtime package dependencies.

```bash
cp .env.example .env
# Fill in two random tokens and, optionally, a Tavily API key.
set -a; . ./.env; set +a
npm test
npm start
```

The server listens on `127.0.0.1:4746` by default. Put it behind your own HTTPS
reverse proxy if a browser on another device needs to reach it.

## API

Reader or administrator token:

- `GET /api/feed/current?limit=6`
- `GET /api/feed/history?limit=50`
- `GET /api/feed/interests`
- `POST /api/feed/items/:id/events`

Administrator token:

- `PUT /api/feed/interests`
- `POST /api/feed/batches`
- `POST /api/feed/refresh`

Supported event types are `open`, `dwell`, `save`, `unsave`, `like`, `dislike`,
and `hide`.

Example interest configuration:

```json
{
  "interests": [
    {
      "id": "local-first",
      "label": "Local-first software",
      "query": "local-first personal software offline sync",
      "weight": 1.2,
      "source": "manual"
    }
  ]
}
```

Only `id`, `label`, `query`, `weight`, and `source` are retained. Unknown fields
are discarded so callers cannot accidentally place memory bodies in the store.

## Scheduling

`node scripts/refresh.js` requests one refresh. Run it from cron, a systemd
timer, or an agent's own scheduler. Driftfeed does not wake an agent or send
messages on its own.

## Privacy and security

- Keep `.env` out of version control.
- Use different long random values for the two bearer tokens.
- Interest queries should be concise and de-identified.
- The API binds to loopback by default.
- No example contains personal data or production paths.

## Status

This is an early, deliberately small release extracted from a working private
deployment. The storage and feedback loop are usable; ranking from feedback,
additional search providers, and a reusable frontend are natural next steps.
