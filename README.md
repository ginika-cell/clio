# Clio

Scroll open-access medical research like a social feed, read whole papers, and listen to them.

**Live at [cliomed.online](https://www.cliomed.online)**

![The Clio feed: open-access papers with their figures, journal and date](docs/screenshot-feed.jpg)

![A paper unrolled as a thread of short posts](docs/screenshot-thread.jpg)

Clio pulls the latest open-access papers from journals on every continent into one feed.
Each paper can be read in full in a distraction-free reader, unrolled as a thread of short
posts, or read aloud.

## Features

- **Feed** of open-access papers, filterable by specialty, study type and journal, with full-text search
- **Journals from every region**: Africa, Asia, Europe, Latin America, North America, Oceania, plus global archives
  (Europe PMC, PubMed, PLOS, medRxiv, DOAJ, OpenAlex). Add your own journal by ISSN.
- **Daily updates**: the newest papers from every enabled journal are fetched once a day
- **Full-text reader** with figures, highlights, saved reading position and citations
- **Paper as a thread**: unfold any paper section by section as short posts
- **Read aloud** using the voices built into your browser, nothing to download
  (Edge's "Natural" voices and Chrome's Google voices sound best)
- **Library and ledger**: shelves, a reading queue, and a record of what you've read
- Works offline on the papers already in your library

## Running it on your computer

Requires **Node.js 24 or newer** (Clio uses Node's built-in SQLite).

```bash
npm install
npm run server   # API on http://127.0.0.1:8787
npm run dev      # app on http://localhost:5173
```

Run the two commands in separate terminals, then open http://localhost:5173.
On first start Clio creates its database in `server/data/` and fetches papers from every source.

Optional settings (API keys for higher rate limits, contact email for API etiquette)
are listed in [`.env.example`](.env.example).

## Hosting it for free on Vercel

The public site is read-only: each deploy builds a snapshot of the paper database,
and a daily job triggers a fresh deploy to pull in the newest papers. Visitors' reading
history, shelves, highlights and journal choices are stored only in their own browser.

1. Sign in at [vercel.com](https://vercel.com) with your GitHub account (the free Hobby plan is enough).
2. **Add New → Project**, import this repository, and click **Deploy**. Leave the settings as they are:
   `vercel.json` already sets the build. Each build takes about 25 minutes while it collects papers and their full texts.
3. Turn on the daily update:
   - **Settings → Git → Deploy Hooks**: create a hook (any name, branch `main`) and copy its URL.
   - **Settings → Environment Variables**: add `DEPLOY_HOOK_URL` (the hook URL) and `CRON_SECRET`
     (any long random string, e.g. from a password generator).
   - **Deployments**: redeploy the latest deployment so the variables take effect.
4. Your site is live at `https://<project-name>.vercel.app`. To use your own domain later,
   add it under **Settings → Domains** and follow the DNS instructions shown there.

Optional variables are listed in [`.env.example`](.env.example).

## How it works

- `server/`: a small Node HTTP API with SQLite (full-text search via FTS5).
  `connectors.mjs` talks to the open-access APIs, `manuscripts.mjs` fetches and parses full text
  (PMC JATS XML and publisher pages), `seedData.mjs` lists the built-in journals.
- `src/`: the React + TypeScript app (Vite, Tailwind, Framer Motion). Personal data lives in
  `src/services/localData.ts` (the browser's localStorage).
- `scripts/build-snapshot.mjs` builds the hosted database; `api/index.mjs` serves it on Vercel.

Papers come from open-access sources and remain under their publishers' licenses
(most are CC BY). Clio links back to the original article for every paper.

The artwork in `public/assets/` is AI-generated.

## Security

See [SECURITY.md](SECURITY.md) for how the API is protected and how to report a vulnerability.

## License

[MIT](LICENSE)
