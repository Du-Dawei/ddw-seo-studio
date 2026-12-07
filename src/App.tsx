import { useCallback, useEffect, useMemo, useState } from "react";

/* ------------------------------------------------------------------ */
/* API helper                                                          */
/* ------------------------------------------------------------------ */

async function api<T = any>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as any)?.error ?? `Request failed (${res.status})`);
  return data as T;
}

/* ------------------------------------------------------------------ */
/* Small UI atoms                                                      */
/* ------------------------------------------------------------------ */

function ScoreRing({ score, grade }: { score: number; grade: string }) {
  const hue = score >= 80 ? 145 : score >= 60 ? 40 : 5;
  return (
    <div className="ring" style={{ ["--pct" as any]: `${score}`, ["--hue" as any]: hue }}>
      <div className="ring-inner">
        <span className="ring-score">{score}</span>
        <span className="ring-grade">{grade}</span>
      </div>
    </div>
  );
}

function StatusDot({ status }: { status: string }) {
  return <span className={`dot dot-${status}`} aria-label={status} />;
}

function Badge({ children, tone = "neutral" }: { children: React.ReactNode; tone?: string }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */

function Dashboard({ onSeed }: { onSeed: () => void }) {
  const [stats, setStats] = useState<any>(null);
  const [posts, setPosts] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const [s, p] = await Promise.all([api("/stats"), api("/posts")]);
    setStats(s);
    setPosts(p.posts ?? []);
  }, []);

  useEffect(() => {
    load().catch((e) => setMsg(e.message));
  }, [load]);

  async function seed() {
    setBusy(true);
    setMsg("");
    try {
      const r = await api("/seed", { method: "POST" });
      setMsg(`Seeded ${r.clusters} clusters and ${r.keywordsAdded} new keywords.`);
      await load();
      onSeed();
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <section className="card">
        <div className="card-head">
          <h2>Overview</h2>
          <button className="btn btn-ghost" onClick={seed} disabled={busy}>
            {busy ? "Seeding…" : "Seed keyword bank"}
          </button>
        </div>
        {msg && <p className="note">{msg}</p>}
        <div className="statgrid">
          <div className="stat">
            <span className="stat-n">{stats?.posts ?? "—"}</span>
            <span className="stat-l">Posts analysed</span>
          </div>
          <div className="stat">
            <span className="stat-n">{stats?.avgScore ?? "—"}</span>
            <span className="stat-l">Avg SEO score</span>
          </div>
          <div className="stat">
            <span className="stat-n">{stats?.keywords ?? "—"}</span>
            <span className="stat-l">Tracked keywords</span>
          </div>
          <div className="stat">
            <span className="stat-n">{stats?.pages ?? "—"}</span>
            <span className="stat-l">Site pages indexed</span>
          </div>
          <div className="stat">
            <span className="stat-n">{stats?.episodes ?? "—"}</span>
            <span className="stat-l">Training episodes</span>
          </div>
        </div>
        <p className="muted">
          Crawling <code>{stats?.siteOrigin ?? "https://ddwadvisory.com"}</code>
          {stats?.lastScan ? ` · last scan ${stats.lastScan.finished_at ?? stats.lastScan.started_at}` : " · not scanned yet"}
        </p>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Recent analyses</h2>
        </div>
        {posts.length === 0 ? (
          <p className="muted">No posts analysed yet. Open the <strong>Analyze</strong> tab to score your first post.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Title</th>
                <th>Keyword</th>
                <th>Cluster</th>
                <th>Lang</th>
                <th>Score</th>
              </tr>
            </thead>
            <tbody>
              {posts.map((p) => (
                <tr key={p.id}>
                  <td>{p.title}</td>
                  <td className="mono">{p.primary_keyword}</td>
                  <td>{p.cluster ?? "—"}</td>
                  <td>{p.lang}</td>
                  <td>
                    <Badge tone={p.score >= 80 ? "good" : p.score >= 60 ? "warn" : "bad"}>
                      {p.score} {p.grade}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Analyze                                                             */
/* ------------------------------------------------------------------ */

function Analyze() {
  const [title, setTitle] = useState("");
  const [primary, setPrimary] = useState("");
  const [secondary, setSecondary] = useState("");
  const [meta, setMeta] = useState("");
  const [html, setHtml] = useState("");
  const [useAi, setUseAi] = useState(true);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<any>(null);
  const [err, setErr] = useState("");

  async function run() {
    setBusy(true);
    setErr("");
    setReport(null);
    try {
      const r = await api("/analyze", {
        method: "POST",
        body: JSON.stringify({
          title,
          html,
          primaryKeyword: primary,
          secondaryKeywords: secondary.split(",").map((s) => s.trim()).filter(Boolean),
          metaDescription: meta,
          useAi,
        }),
      });
      setReport(r.report);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <section className="card">
        <div className="card-head">
          <h2>Analyse a post</h2>
          <label className="toggle">
            <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} />
            Use Workers AI
          </label>
        </div>
        <div className="grid2">
          <label>
            <span>Title</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Why Taiwanese manufacturers fail in the US market" />
          </label>
          <label>
            <span>Primary keyword</span>
            <input value={primary} onChange={(e) => setPrimary(e.target.value)} placeholder="US market entry" />
          </label>
          <label>
            <span>Secondary keywords (comma separated)</span>
            <input value={secondary} onChange={(e) => setSecondary(e.target.value)} placeholder="美國市場進入, US distributor" />
          </label>
          <label>
            <span>Meta description</span>
            <input value={meta} onChange={(e) => setMeta(e.target.value)} placeholder="120–160 characters" />
          </label>
        </div>
        <label className="full">
          <span>Post content (HTML or plain text)</span>
          <textarea
            rows={12}
            value={html}
            onChange={(e) => setHtml(e.target.value)}
            placeholder="<h1>…</h1><p>Paste the full post body here…</p>"
          />
        </label>
        <div className="actions">
          <button className="btn" onClick={run} disabled={busy || !html || !primary}>
            {busy ? "Analysing…" : "Analyse"}
          </button>
          {err && <span className="err">{err}</span>}
        </div>
      </section>

      {report && <ReportView report={report} />}
    </div>
  );
}

function ReportView({ report }: { report: any }) {
  return (
    <div className="stack">
      <section className="card">
        <div className="report-top">
          <ScoreRing score={report.score} grade={report.grade} />
          <div className="report-meta">
            <div className="kv"><span>Words</span><strong>{report.wordCount}</strong></div>
            <div className="kv"><span>Detected language</span><strong>{report.lang}</strong></div>
            <div className="kv"><span>Primary keyword</span><strong className="mono">{report.primary.term}</strong></div>
            <div className="kv"><span>Occurrences</span><strong>{report.primary.count}</strong></div>
            <div className="kv"><span>Density</span><strong>{(report.primary.density * 100).toFixed(2)}%</strong></div>
            <div className="kv"><span>Links</span><strong>{report.internalLinks} internal / {report.externalLinks} external</strong></div>
          </div>
        </div>
      </section>

      <section className="card">
        <h2>Checks</h2>
        <ul className="checks">
          {report.checks.map((c: any) => (
            <li key={c.id}>
              <StatusDot status={c.status} />
              <div>
                <strong>{c.label}</strong>
                <span className="muted"> — {c.detail}</span>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {report.secondary?.length > 0 && (
        <section className="card">
          <h2>Secondary keywords</h2>
          <table className="table">
            <thead><tr><th>Term</th><th>Count</th><th>Density</th></tr></thead>
            <tbody>
              {report.secondary.map((s: any) => (
                <tr key={s.term}>
                  <td className="mono">{s.term}</td>
                  <td>{s.count}</td>
                  <td>{(s.density * 100).toFixed(2)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="card">
        <h2>Top terms in the post</h2>
        <div className="chips">
          {report.candidates.map((c: string) => <span className="chip" key={c}>{c}</span>)}
        </div>
      </section>

      {report.aiError && <p className="err">AI enrichment skipped: {report.aiError}</p>}

      {report.ai && (
        <>
          <section className="card">
            <div className="card-head">
              <h2>AI keyword suggestions</h2>
              {report.ai.cluster && <Badge tone="good">{report.ai.cluster}</Badge>}
            </div>
            <table className="table">
              <thead><tr><th>Term</th><th>Lang</th><th>Intent</th><th>Business goal</th><th>Why</th></tr></thead>
              <tbody>
                {report.ai.suggestedKeywords.map((k: any, i: number) => (
                  <tr key={i}>
                    <td className="mono">{k.term}</td>
                    <td>{k.lang}</td>
                    <td>{k.intent}</td>
                    <td>{k.bizIntent}</td>
                    <td className="muted">{k.rationale}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <div className="grid2">
            <section className="card">
              <h2>Traditional Chinese terms to add</h2>
              <div className="chips">
                {report.ai.zhTwTerms.map((t: string) => <span className="chip chip-cjk" key={t}>{t}</span>)}
              </div>
            </section>
            <section className="card">
              <h2>Content gaps</h2>
              <ul className="plain">{report.ai.gaps.map((g: string, i: number) => <li key={i}>{g}</li>)}</ul>
            </section>
          </div>

          <section className="card">
            <h2>Title ideas</h2>
            <ul className="plain">{report.ai.titleIdeas.map((t: string, i: number) => <li key={i}>{t}</li>)}</ul>
            {report.ai.metaDescription && (
              <p className="muted"><strong>Suggested meta:</strong> {report.ai.metaDescription}</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Site scan                                                           */
/* ------------------------------------------------------------------ */

function Scan() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [pages, setPages] = useState<any[]>([]);
  const [coverage, setCoverage] = useState<any>(null);
  const [scan, setScan] = useState<any>(null);

  const load = useCallback(async () => {
    const [p, c, s] = await Promise.all([api("/pages"), api("/coverage"), api("/scan/latest")]);
    setPages(p.pages ?? []);
    setCoverage(c);
    setScan(s.scan);
  }, []);

  useEffect(() => {
    load().catch((e) => setMsg(e.message));
  }, [load]);

  async function run() {
    setBusy(true);
    setMsg("");
    try {
      const r = await api("/scan", { method: "POST" });
      setMsg(`Scanned ${r.pagesFound} URL(s), indexed ${r.pagesIndexed}. ${r.notes ?? ""}`);
      await load();
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <section className="card">
        <div className="card-head">
          <h2>Crawl ddwadvisory.com</h2>
          <button className="btn" onClick={run} disabled={busy}>
            {busy ? "Scanning…" : "Scan site"}
          </button>
        </div>
        <p className="muted">
          Reads <code>/sitemap.xml</code>, fetches up to 60 pages, and indexes title, H1, language and body text.
          {scan ? ` Last run: ${scan.finished_at ?? scan.started_at} (${scan.status}).` : " Never run."}
        </p>
        {msg && <p className="note">{msg}</p>}
      </section>

      {coverage && (
        <section className="card">
          <h2>Keyword coverage</h2>
          <div className="statgrid">
            <div className="stat"><span className="stat-n">{coverage.totalPages}</span><span className="stat-l">Pages indexed</span></div>
            <div className="stat"><span className="stat-n">{coverage.covered}</span><span className="stat-l">Keywords covered</span></div>
            <div className="stat"><span className="stat-n">{coverage.gaps}</span><span className="stat-l">Keyword gaps</span></div>
          </div>
          <table className="table">
            <thead><tr><th>Keyword</th><th>Lang</th><th>Cluster</th><th>Pages</th></tr></thead>
            <tbody>
              {coverage.rows.map((r: any) => (
                <tr key={r.id}>
                  <td className="mono">{r.term}</td>
                  <td>{r.lang}</td>
                  <td>{r.cluster}</td>
                  <td>
                    {r.pageCount > 0 ? (
                      <Badge tone="good">{r.pageCount}</Badge>
                    ) : (
                      <Badge tone="bad">gap</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {pages.length > 0 && (
        <section className="card">
          <h2>Indexed pages</h2>
          <table className="table">
            <thead><tr><th>URL</th><th>Title</th><th>H1</th><th>Lang</th><th>Words</th></tr></thead>
            <tbody>
              {pages.map((p) => (
                <tr key={p.id}>
                  <td className="mono trunc">{p.url}</td>
                  <td className="trunc">{p.title}</td>
                  <td className="trunc">{p.h1}</td>
                  <td>{p.lang}</td>
                  <td>{p.word_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Keywords                                                            */
/* ------------------------------------------------------------------ */

function Keywords() {
  const [data, setData] = useState<{ keywords: any[]; clusters: any[] }>({ keywords: [], clusters: [] });
  const [filter, setFilter] = useState("all");
  const [langFilter, setLangFilter] = useState("all");
  const [form, setForm] = useState({ term: "", lang: "en", cluster: "", priority: 3 });
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    setData(await api("/keywords"));
  }, []);

  useEffect(() => {
    load().catch((e) => setMsg(e.message));
  }, [load]);

  const rows = useMemo(
    () =>
      data.keywords.filter(
        (k) =>
          (filter === "all" || k.cluster === filter) &&
          (langFilter === "all" || k.lang === langFilter)
      ),
    [data.keywords, filter, langFilter]
  );

  const grouped = useMemo(() => {
    const m = new Map<string, any[]>();
    for (const k of rows) {
      if (!m.has(k.cluster)) m.set(k.cluster, []);
      m.get(k.cluster)!.push(k);
    }
    return [...m.entries()];
  }, [rows]);

  async function add() {
    if (!form.term || !form.cluster) {
      setMsg("Term and cluster are required.");
      return;
    }
    try {
      await api("/keywords", { method: "POST", body: JSON.stringify(form) });
      setForm({ ...form, term: "" });
      setMsg("");
      await load();
    } catch (e: any) {
      setMsg(e.message);
    }
  }

  async function remove(id: number) {
    await api(`/keywords/${id}`, { method: "DELETE" });
    await load();
  }

  return (
    <div className="stack">
      <section className="card">
        <div className="card-head">
          <h2>Keyword universe</h2>
          <div className="filters">
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="all">All clusters</option>
              {data.clusters.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
            </select>
            <select value={langFilter} onChange={(e) => setLangFilter(e.target.value)}>
              <option value="all">All languages</option>
              <option value="en">English</option>
              <option value="zh-TW">Traditional Chinese</option>
            </select>
          </div>
        </div>

        <div className="addrow">
          <input placeholder="New keyword" value={form.term} onChange={(e) => setForm({ ...form, term: e.target.value })} />
          <select value={form.lang} onChange={(e) => setForm({ ...form, lang: e.target.value })}>
            <option value="en">en</option>
            <option value="zh-TW">zh-TW</option>
          </select>
          <select value={form.cluster} onChange={(e) => setForm({ ...form, cluster: e.target.value })}>
            <option value="">Cluster…</option>
            {data.clusters.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
          </select>
          <select value={form.priority} onChange={(e) => setForm({ ...form, priority: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5].map((p) => <option key={p} value={p}>P{p}</option>)}
          </select>
          <button className="btn" onClick={add}>Add</button>
        </div>
        {msg && <p className="err">{msg}</p>}
      </section>

      {grouped.map(([cluster, list]) => (
        <section className="card" key={cluster}>
          <div className="card-head">
            <h2>{cluster}</h2>
            <Badge>{list.length}</Badge>
          </div>
          <table className="table">
            <thead><tr><th>Term</th><th>Lang</th><th>Intent</th><th>Goal</th><th>Priority</th><th /></tr></thead>
            <tbody>
              {list.map((k) => (
                <tr key={k.id}>
                  <td className="mono">{k.term}</td>
                  <td>{k.lang}</td>
                  <td>{k.intent ?? "—"}</td>
                  <td>{k.biz_intent ?? "—"}</td>
                  <td>P{k.priority}</td>
                  <td><button className="linkbtn" onClick={() => remove(k.id)}>remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Training                                                            */
/* ------------------------------------------------------------------ */

function Training() {
  const [episodes, setEpisodes] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const r = await api("/training");
    setEpisodes(r.episodes ?? []);
  }, []);

  useEffect(() => {
    load().catch((e) => setMsg(e.message));
  }, [load]);

  async function generate() {
    setBusy(true);
    setMsg("");
    try {
      const r = await api("/training/generate", { method: "POST" });
      setMsg(`Generated ${r.episodes} episodes from your keyword clusters.`);
      await load();
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function toggle(ep: any) {
    const next = ep.status === "planned" ? "published" : "planned";
    await api(`/training/${ep.id}`, { method: "PATCH", body: JSON.stringify({ status: next }) });
    await load();
  }

  return (
    <div className="stack">
      <section className="card">
        <div className="card-head">
          <h2>Training series plan</h2>
          <button className="btn" onClick={generate} disabled={busy}>
            {busy ? "Generating…" : "Generate from clusters"}
          </button>
        </div>
        <p className="muted">
          Builds a two-episode arc per keyword cluster, each mapped to its highest-priority keywords.
          Seed the keyword bank first so clusters have terms.
        </p>
        {msg && <p className="note">{msg}</p>}
      </section>

      {episodes.length === 0 ? (
        <section className="card"><p className="muted">No episodes yet.</p></section>
      ) : (
        <section className="card">
          <table className="table">
            <thead><tr><th>#</th><th>Title</th><th>Cluster</th><th>Format</th><th>Target keywords</th><th>Status</th></tr></thead>
            <tbody>
              {episodes.map((ep) => {
                let kws: string[] = [];
                try { kws = JSON.parse(ep.target_keywords || "[]"); } catch {}
                return (
                  <tr key={ep.id}>
                    <td>{ep.episode_no}</td>
                    <td>{ep.title}</td>
                    <td>{ep.cluster}</td>
                    <td>{ep.format}</td>
                    <td>
                      <div className="chips">
                        {kws.slice(0, 4).map((k) => <span className="chip" key={k}>{k}</span>)}
                      </div>
                    </td>
                    <td>
                      <button className="linkbtn" onClick={() => toggle(ep)}>
                        <Badge tone={ep.status === "published" ? "good" : "neutral"}>{ep.status}</Badge>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Shell                                                               */
/* ------------------------------------------------------------------ */

const TABS = [
  { id: "dashboard", label: "Dashboard" },
  { id: "analyze", label: "Analyze" },
  { id: "scan", label: "Site Scan" },
  { id: "keywords", label: "Keywords" },
  { id: "training", label: "Training" },
] as const;

export default function App() {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("dashboard");
  const [nonce, setNonce] = useState(0);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">DDW</span>
          <div>
            <h1>SEO Studio</h1>
            <p>Bilingual keyword workbench · Taiwan manufacturers → US &amp; Western markets</p>
          </div>
        </div>
        <nav className="tabs">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={tab === t.id ? "tab active" : "tab"}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="content" key={nonce}>
        {tab === "dashboard" && <Dashboard onSeed={() => setNonce((n) => n + 1)} />}
        {tab === "analyze" && <Analyze />}
        {tab === "scan" && <Scan />}
        {tab === "keywords" && <Keywords />}
        {tab === "training" && <Training />}
      </main>
    </div>
  );
}
