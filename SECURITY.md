# Security

Clio is designed to run on your own computer.

- The API listens on `127.0.0.1` only and is not reachable from other machines.
- It answers only Clio's own pages: requests from other websites are refused, and
  requests with a non-local `Host` header are rejected (protection against DNS rebinding).
- Request bodies are size-limited and validated; errors don't expose internal details.
- The figure proxy only fetches images from PubMed Central, Europe PMC and medRxiv,
  and refuses redirects that leave those hosts.
- Links from paper metadata are only used if they are plain `http(s)` URLs.
- No API keys are required. Optional keys are read from environment variables and
  must never be committed (`.env` is git-ignored).
- Your reading history lives in `server/data/` on your machine and is git-ignored.

If you expose Clio beyond localhost (for example behind a reverse proxy), add your
own authentication: the API has no user accounts.

## Reporting a vulnerability

Please open a private security advisory on GitHub
("Security" tab → "Report a vulnerability") rather than a public issue.
