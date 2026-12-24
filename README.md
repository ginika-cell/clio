# Clio

Scroll open-access medical research like a social feed, read whole papers, and listen to them.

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

## Running it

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

## How it works

- `server/`: a small Node HTTP API with SQLite (full-text search via FTS5).
  `connectors.mjs` talks to the open-access APIs, `manuscripts.mjs` fetches and parses full text
  (PMC JATS XML and publisher pages), `seedData.mjs` lists the built-in journals.
- `src/`: the React + TypeScript app (Vite, Tailwind, Framer Motion).

Papers come from open-access sources and remain under their publishers' licenses
(most are CC BY). Clio links back to the original article for every paper.

The artwork in `public/assets/` is AI-generated.

## Security

Clio is meant to run locally. See [SECURITY.md](SECURITY.md) for what the API protects
against and how to report a vulnerability.

## License

[MIT](LICENSE)
