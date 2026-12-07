# DDW SEO Studio

A bilingual (English / Traditional Chinese) keyword SEO workbench for **ddwadvisory.com**.

Built for the niche: Taiwan-based mid-sized manufacturers (50–200 staff) that want to
**sell into**, **open an office in**, or **explore** the US and Western markets — plus the
training series that supports that audience.

## What it does

| Tab | Purpose |
| --- | --- |
| **Dashboard** | Counts, average score, last crawl, one-click seed of the keyword bank. |
| **Analyze** | Paste a post → scored report (0–100) with 11 weighted checks, keyword density, heading structure, link counts, and AI keyword suggestions in both languages. |
| **Site Scan** | Crawls `ddwadvisory.com/sitemap.xml`, indexes up to 60 pages, and shows which tracked keywords each page actually covers — and which are gaps. |
| **Keywords** | The keyword universe: 50 seeded terms across 7 clusters, each tagged language, search intent, business goal (sales / office / exploration / training) and priority. |
| **Training** | Generates a two-episode arc per keyword cluster, with target keywords attached. |

## Why Traditional Chinese is handled differently

Chinese has no whitespace word boundaries, so `shared/engine.ts` tokenises CJK text into
**character bigrams** and counts phrase occurrences by substring. English uses word-boundary
regex. The analyser auto-detects the post's language from the CJK character ratio.

## Architecture

- **Worker** (`worker/index.ts`) — JSON API at `/api/*`, D1 access, site crawler.
- **React SPA** (`src/`) — built by Vite, served as static assets by the same Worker.
- **D1** — posts, keywords, clusters, site pages, scans, training episodes.
- **Workers AI** — `@cf/meta/llama-3.3-70b-instruct-fp8-fast` for keyword suggestions,
  zh-TW term discovery, content gaps and title ideas. If the model fails, the deterministic
  analysis still returns — AI is additive, never blocking.

## Setup

```bash
npm install

# 1. Create the D1 database
npx wrangler d1 create ddw-seo
#    → copy the database_id into wrangler.jsonc (d1_databases[0].database_id)

# 2. Apply the schema
npm run db:migrate:remote

# 3. Run locally
npm run dev

# 4. Deploy
npm run deploy
```

Then open the app, go to **Dashboard → Seed keyword bank**, and run **Site Scan** once.

## Notes

- `SITE_ORIGIN` in `wrangler.jsonc` is `https://ddwadvisory.com`. Change it if you crawl a
  staging host.
- The crawler sends `DDWSEOBot/1.0` as its user agent and is polite: 5 concurrent fetches,
  60 page cap.
- Workers AI is invoked per analysis. If your account has no Workers AI allocation the
  `useAi` toggle will surface the error and the deterministic report still renders.
