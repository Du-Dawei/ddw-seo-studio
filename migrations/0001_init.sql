-- DDW SEO Studio — initial schema
-- Apply with: wrangler d1 migrations apply ddw-seo --remote

CREATE TABLE IF NOT EXISTS clusters (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL UNIQUE,
  description TEXT,
  pillar_url  TEXT
);

CREATE TABLE IF NOT EXISTS keywords (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  term        TEXT NOT NULL,
  lang        TEXT NOT NULL DEFAULT 'en',
  cluster     TEXT NOT NULL,
  intent      TEXT,
  biz_intent  TEXT,
  priority    INTEGER NOT NULL DEFAULT 3,
  notes       TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (term, lang)
);
CREATE INDEX IF NOT EXISTS idx_keywords_cluster ON keywords (cluster);
CREATE INDEX IF NOT EXISTS idx_keywords_lang    ON keywords (lang);

CREATE TABLE IF NOT EXISTS posts (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  title            TEXT NOT NULL,
  url              TEXT,
  content          TEXT NOT NULL,
  lang             TEXT NOT NULL DEFAULT 'en',
  primary_keyword  TEXT,
  cluster          TEXT,
  score            INTEGER,
  grade            TEXT,
  report_json      TEXT,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_posts_cluster ON posts (cluster);

CREATE TABLE IF NOT EXISTS site_pages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  url         TEXT NOT NULL UNIQUE,
  title       TEXT,
  h1          TEXT,
  lang        TEXT,
  word_count  INTEGER,
  content     TEXT,
  scanned_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS scans (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at     TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at    TEXT,
  status         TEXT NOT NULL DEFAULT 'running',
  pages_found    INTEGER NOT NULL DEFAULT 0,
  pages_indexed  INTEGER NOT NULL DEFAULT 0,
  notes          TEXT
);

CREATE TABLE IF NOT EXISTS training_episodes (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  episode_no       INTEGER NOT NULL,
  title            TEXT NOT NULL,
  cluster          TEXT,
  target_keywords  TEXT,
  format           TEXT,
  notes            TEXT,
  status           TEXT NOT NULL DEFAULT 'planned',
  created_at       TEXT NOT NULL DEFAULT (datetime('now'))
);
