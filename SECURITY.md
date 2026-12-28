# Security

## Hosted site (Vercel)

- The public API is **read-only**. It serves a database snapshot built at deploy time;
  no request can add, change or delete anything on the server.
- Visitors' personal data (reading history, queue, shelves, highlights, reading positions,
  journal choices) is stored **only in their own browser**. The server has no user data to leak.
  When a feed needs that data (e.g. "Unread"), it is sent with the request and not stored.
- The hosted site uses Google Analytics (GA4) to count visits and pages viewed. It does not
  receive reading history, highlights or anything else stored in the browser.
- Adding journals is done in the code (`server/seedData.mjs`), not from the website.
- The daily refresh endpoint only works with the `CRON_SECRET` that Vercel sends.
- Responses carry `nosniff`, `X-Frame-Options: DENY` and a strict referrer policy;
  only the site's own pages get CORS access.

## Running locally

- The API listens on `127.0.0.1` only and answers only Clio's own pages. Requests from other
  websites are refused, and requests with a non-local `Host` header are rejected
  (protection against DNS rebinding).

## Both

- Request bodies are size-limited and validated; errors don't expose internal details.
- The figure proxy only fetches images from PubMed Central, Europe PMC and medRxiv,
  and refuses redirects that leave those hosts.
- Links from paper metadata are only used if they are plain `http(s)` URLs.
- No API keys are required. Optional keys and secrets are read from environment variables
  and must never be committed (`.env` is git-ignored).

## Reporting a vulnerability

Please open a private security advisory on GitHub
("Security" tab → "Report a vulnerability") rather than a public issue.
