import {
  analyzeContent,
  aiEnrich,
  stripHtml,
  extractHeadings,
  countPhrase,
  SEED_CLUSTERS,
  SEED_KEYWORDS,
  type Lang,
} from "../shared/engine";

export interface Env {
  DB: D1Database;
  AI: Ai;
  ASSETS: Fetcher;
  SITE_ORIGIN: string;
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

const bad = (message: string, status = 400) => json({ error: message }, status);

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await handleApi(request, env, url);
      } catch (err: any) {
        return json({ error: err?.message ?? "Internal error" }, 500);
      }
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;

/* ------------------------------------------------------------------ */

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/^\/api/, "") || "/";
  const method = request.method;

  /* ---------------- stats ---------------- */
  if (path === "/stats" && method === "GET") {
    const [posts, keywords, pages, lastScan, episodes] = await Promise.all([
      env.DB.prepare("SELECT COUNT(*) AS n, AVG(score) AS avg FROM posts").first<{ n: number; avg: number }>(),
      env.DB.prepare("SELECT COUNT(*) AS n FROM keywords").first<{ n: number }>(),
      env.DB.prepare("SELECT COUNT(*) AS n FROM site_pages").first<{ n: number }>(),
      env.DB.prepare("SELECT * FROM scans ORDER BY id DESC LIMIT 1").first(),
      env.DB.prepare("SELECT COUNT(*) AS n FROM training_episodes").first<{ n: number }>(),
    ]);
    return json({
      posts: posts?.n ?? 0,
      avgScore: Math.round(posts?.avg ?? 0),
      keywords: keywords?.n ?? 0,
      pages: pages?.n ?? 0,
      episodes: episodes?.n ?? 0,
      lastScan: lastScan ?? null,
      siteOrigin: env.SITE_ORIGIN,
    });
  }

  /* ---------------- seed ---------------- */
  if (path === "/seed" && method === "POST") {
    for (const c of SEED_CLUSTERS) {
      await env.DB.prepare(
        "INSERT INTO clusters (name, description) VALUES (?, ?) ON CONFLICT(name) DO NOTHING"
      )
        .bind(c.name, c.description)
        .run();
    }
    let added = 0;
    for (const k of SEED_KEYWORDS) {
      const res = await env.DB.prepare(
        `INSERT INTO keywords (term, lang, cluster, intent, biz_intent, priority)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(term, lang) DO NOTHING`
      )
        .bind(k.term, k.lang, k.cluster, k.intent, k.bizIntent, k.priority)
        .run();
      added += res.meta?.changes ?? 0;
    }
    return json({ ok: true, clusters: SEED_CLUSTERS.length, keywordsAdded: added });
  }

  /* ---------------- keywords ---------------- */
  if (path === "/keywords" && method === "GET") {
    const rows = await env.DB.prepare(
      "SELECT * FROM keywords ORDER BY cluster, priority, term"
    ).all();
    const clusters = await env.DB.prepare("SELECT * FROM clusters ORDER BY id").all();
    return json({ keywords: rows.results, clusters: clusters.results });
  }

  if (path === "/keywords" && method === "POST") {
    const b: any = await request.json();
    if (!b.term || !b.cluster) return bad("term and cluster are required");
    await env.DB.prepare(
      `INSERT INTO keywords (term, lang, cluster, intent, biz_intent, priority, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(term, lang) DO UPDATE SET cluster=excluded.cluster, priority=excluded.priority`
    )
      .bind(
        String(b.term).trim(),
        b.lang === "zh-TW" ? "zh-TW" : "en",
        b.cluster,
        b.intent ?? null,
        b.bizIntent ?? null,
        Number(b.priority) || 3,
        b.notes ?? null
      )
      .run();
    return json({ ok: true });
  }

  const kwDel = path.match(/^\/keywords\/(\d+)$/);
  if (kwDel && method === "DELETE") {
    await env.DB.prepare("DELETE FROM keywords WHERE id = ?").bind(Number(kwDel[1])).run();
    return json({ ok: true });
  }

  /* ---------------- posts ---------------- */
  if (path === "/posts" && method === "GET") {
    const rows = await env.DB.prepare(
      "SELECT id, title, url, lang, primary_keyword, cluster, score, grade, created_at FROM posts ORDER BY id DESC LIMIT 100"
    ).all();
    return json({ posts: rows.results });
  }

  const postGet = path.match(/^\/posts\/(\d+)$/);
  if (postGet && method === "GET") {
    const row = await env.DB.prepare("SELECT * FROM posts WHERE id = ?").bind(Number(postGet[1])).first();
    if (!row) return bad("not found", 404);
    return json(row);
  }
  if (postGet && method === "DELETE") {
    await env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(Number(postGet[1])).run();
    return json({ ok: true });
  }

  /* ---------------- analyze ---------------- */
  if (path === "/analyze" && method === "POST") {
    const b: any = await request.json();
    if (!b.html || !b.primaryKeyword) return bad("html and primaryKeyword are required");

    const report = analyzeContent({
      html: b.html,
      primaryKeyword: String(b.primaryKeyword).trim(),
      secondaryKeywords: Array.isArray(b.secondaryKeywords) ? b.secondaryKeywords : [],
      title: b.title ?? "",
      metaDescription: b.metaDescription ?? "",
      origin: env.SITE_ORIGIN,
    });

    if (b.useAi !== false) {
      try {
        const ai = await aiEnrich(env, b.html, report.primary.term, report.lang);
        if (ai) report.ai = ai;
        else report.aiError = "The model returned an unparseable response.";
      } catch (e: any) {
        report.aiError = e?.message ?? "Workers AI call failed.";
      }
    }

    const title = (b.title ?? "").trim() || report.headings.find((h) => h.level === 1)?.text || "Untitled post";
    const cluster = report.ai?.cluster || b.cluster || null;

    const ins = await env.DB.prepare(
      `INSERT INTO posts (title, url, content, lang, primary_keyword, cluster, score, grade, report_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        title,
        b.url ?? null,
        b.html,
        report.lang,
        report.primary.term,
        cluster,
        report.score,
        report.grade,
        JSON.stringify(report)
      )
      .run();

    return json({ id: ins.meta?.last_row_id ?? null, report });
  }

  /* ---------------- scan ---------------- */
  if (path === "/scan" && method === "POST") {
    const result = await runScan(env);
    return json(result);
  }

  if (path === "/scan/latest" && method === "GET") {
    const row = await env.DB.prepare("SELECT * FROM scans ORDER BY id DESC LIMIT 1").first();
    return json({ scan: row ?? null });
  }

  if (path === "/pages" && method === "GET") {
    const rows = await env.DB.prepare(
      "SELECT id, url, title, h1, lang, word_count, scanned_at FROM site_pages ORDER BY url"
    ).all();
    return json({ pages: rows.results });
  }

  /* ---------------- coverage ---------------- */
  if (path === "/coverage" && method === "GET") {
    const pages = await env.DB.prepare("SELECT url, title, content FROM site_pages").all<{
      url: string;
      title: string;
      content: string;
    }>();
    const kws = await env.DB.prepare(
      "SELECT id, term, lang, cluster, priority FROM keywords ORDER BY priority, term"
    ).all<{ id: number; term: string; lang: string; cluster: string; priority: number }>();

    const rows = kws.results.map((k) => {
      const hits = pages.results.filter((p) => countPhrase(p.content || "", k.term) > 0);
      return {
        ...k,
        pageCount: hits.length,
        sampleUrls: hits.slice(0, 3).map((p) => p.url),
      };
    });

    const covered = rows.filter((r) => r.pageCount > 0).length;
    return json({
      totalPages: pages.results.length,
      totalKeywords: rows.length,
      covered,
      gaps: rows.filter((r) => r.pageCount === 0).length,
      rows,
    });
  }

  /* ---------------- training ---------------- */
  if (path === "/training" && method === "GET") {
    const rows = await env.DB.prepare(
      "SELECT * FROM training_episodes ORDER BY episode_no"
    ).all();
    return json({ episodes: rows.results });
  }

  if (path === "/training/generate" && method === "POST") {
    const clusters = await env.DB.prepare("SELECT name FROM clusters ORDER BY id").all<{ name: string }>();
    const kws = await env.DB.prepare(
      "SELECT term, lang, cluster, priority FROM keywords ORDER BY priority"
    ).all<{ term: string; lang: string; cluster: string; priority: number }>();

    await env.DB.prepare("DELETE FROM training_episodes").run();

    let n = 1;
    for (const c of clusters.results) {
      const ck = kws.results.filter((k) => k.cluster === c.name).slice(0, 6);
      const titles = [
        `${c.name}: what Taiwanese manufacturers get wrong`,
        `${c.name}: a practical playbook for 50–200 person firms`,
      ];
      for (const t of titles) {
        await env.DB.prepare(
          `INSERT INTO training_episodes (episode_no, title, cluster, target_keywords, format, notes)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
          .bind(
            n,
            t,
            c.name,
            JSON.stringify(ck.map((k) => k.term)),
            n % 2 === 1 ? "Video + worksheet" : "Live workshop",
            ck.length ? "" : "No keywords mapped to this cluster yet."
          )
          .run();
        n++;
      }
    }
    return json({ ok: true, episodes: n - 1 });
  }

  const epPatch = path.match(/^\/training\/(\d+)$/);
  if (epPatch && method === "PATCH") {
    const b: any = await request.json();
    await env.DB.prepare("UPDATE training_episodes SET status = ? WHERE id = ?")
      .bind(b.status ?? "planned", Number(epPatch[1]))
      .run();
    return json({ ok: true });
  }

  return bad(`Unknown endpoint: ${method} ${path}`, 404);
}

/* ------------------------------------------------------------------ */
/* Site crawl                                                          */
/* ------------------------------------------------------------------ */

const CRAWL_UA = "DDWSEOBot/1.0 (+https://ddwadvisory.com)";
const SKIP_EXT = /\.(xml|jpg|jpeg|png|svg|pdf|webp|gif|ico|css|js|zip|woff2?)$/i;

async function fetchText(url: string): Promise<string | null> {
  try {
    const r = await fetch(url, { headers: { "user-agent": CRAWL_UA } });
    if (!r.ok) return null;
    return await r.text();
  } catch {
    return null;
  }
}

function extractLocs(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1].trim());
}

/**
 * Find page URLs from a sitemap. Tries robots.txt declarations first, then the
 * common filenames (Astro emits /sitemap-index.xml), and follows one level of
 * nested sitemap indexes.
 */
async function discoverFromSitemap(origin: string): Promise<{ urls: string[]; notes: string[] }> {
  const notes: string[] = [];
  const candidates: string[] = [];

  const robots = await fetchText(`${origin}/robots.txt`);
  if (robots) {
    for (const m of robots.matchAll(/^\s*sitemap:\s*(\S+)/gim)) candidates.push(m[1].trim());
  }

  for (const p of ["/sitemap.xml", "/sitemap-index.xml", "/sitemap_index.xml", "/sitemap-0.xml"]) {
    candidates.push(origin + p);
  }

  const seen = new Set<string>();
  const pageUrls: string[] = [];

  for (const c of [...new Set(candidates)]) {
    if (seen.has(c)) continue;
    seen.add(c);

    const xml = await fetchText(c);
    if (!xml) continue;
    const locs = extractLocs(xml);
    if (locs.length === 0) continue;

    if (/<sitemapindex/i.test(xml)) {
      for (const child of locs.slice(0, 10)) {
        if (seen.has(child)) continue;
        seen.add(child);
        const childXml = await fetchText(child);
        if (childXml) pageUrls.push(...extractLocs(childXml));
      }
      notes.push(`sitemap index at ${c} (${locs.length} child sitemap(s))`);
    } else {
      pageUrls.push(...locs);
      notes.push(`sitemap at ${c} (${locs.length} URL(s))`);
    }

    if (pageUrls.length > 0) break;
  }

  return { urls: pageUrls, notes };
}

/** Fallback for sites with no sitemap: breadth-first crawl of internal links. */
async function discoverFromLinks(origin: string, max = 60): Promise<{ urls: string[]; notes: string[] }> {
  const norm = (u: string) => u.replace(/\/+$/, "");
  const start = norm(origin);
  const queue: string[] = [start];
  const seen = new Set<string>();
  const found: string[] = [];

  while (queue.length > 0 && found.length < max) {
    const url = queue.shift()!;
    if (seen.has(url)) continue;
    seen.add(url);

    const html = await fetchText(url);
    if (!html) continue;
    found.push(url);

    for (const m of html.matchAll(/<a\s[^>]*href=["']([^"'#]+)["']/gi)) {
      const href = m[1].trim();
      if (!href || /^(mailto:|tel:|javascript:)/i.test(href)) continue;
      let abs: string;
      try {
        abs = norm(new URL(href, url).toString().split("#")[0]);
      } catch {
        continue;
      }
      if (!abs.startsWith(start) || SKIP_EXT.test(abs)) continue;
      if (!seen.has(abs) && !queue.includes(abs)) queue.push(abs);
    }
  }

  return {
    urls: found,
    notes: [`no sitemap found — discovered ${found.length} page(s) by following internal links`],
  };
}

async function runScan(env: Env) {
  const origin = env.SITE_ORIGIN.replace(/\/+$/, "");
  const notes: string[] = [];

  const ins = await env.DB.prepare("INSERT INTO scans (status) VALUES ('running')").run();
  const scanId = ins.meta?.last_row_id;

  const sm = await discoverFromSitemap(origin);
  notes.push(...sm.notes);
  let locs = sm.urls;

  if (locs.length === 0) {
    const lk = await discoverFromLinks(origin, 60);
    notes.push(...lk.notes);
    locs = lk.urls;
  }

  locs = [...new Set(locs.map((u) => u.replace(/\/+$/, "")))]
    .filter((u) => u.startsWith(origin) && !SKIP_EXT.test(u))
    .slice(0, 60);

  if (locs.length === 0) {
    locs = [`${origin}/`];
    notes.push("nothing discovered — indexed the homepage only");
  }

  let indexed = 0;
  for (let i = 0; i < locs.length; i += 5) {
    const batch = locs.slice(i, i + 5);
    const results = await Promise.all(
      batch.map(async (u) => {
        try {
          const r = await fetch(u, {
            headers: { "user-agent": "DDWSEOBot/1.0 (+https://ddwadvisory.com)" },
          });
          if (!r.ok) return null;
          const html = await r.text();
          const rawTitle = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
          const h1 = extractHeadings(html).find((h) => h.level === 1)?.text ?? "";
          const text = stripHtml(html);
          const cjk = (text.match(/[\u3400-\u4dbf\u4e00-\u9fff]/g) ?? []).length;
          return {
            url: u,
            title: stripHtml(rawTitle),
            h1,
            lang: cjk > 40 ? "zh-TW" : "en",
            wordCount: text.split(/\s+/).filter(Boolean).length,
            content: text.slice(0, 12000),
          };
        } catch {
          return null;
        }
      })
    );

    for (const p of results) {
      if (!p) continue;
      await env.DB.prepare(
        `INSERT INTO site_pages (url, title, h1, lang, word_count, content, scanned_at)
         VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(url) DO UPDATE SET
           title = excluded.title,
           h1 = excluded.h1,
           lang = excluded.lang,
           word_count = excluded.word_count,
           content = excluded.content,
           scanned_at = datetime('now')`
      )
        .bind(p.url, p.title, p.h1, p.lang, p.wordCount, p.content)
        .run();
      indexed++;
    }
  }

  if (scanId) {
    await env.DB.prepare(
      `UPDATE scans SET status='done', finished_at=datetime('now'), pages_found=?, pages_indexed=?, notes=?
       WHERE id=?`
    )
      .bind(locs.length, indexed, notes.join("; ") || null, scanId)
      .run();
  }

  return { ok: true, pagesFound: locs.length, pagesIndexed: indexed, notes: notes.join("; ") };
}
