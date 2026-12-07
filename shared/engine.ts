/**
 * DDW SEO Studio — analysis engine.
 *
 * Pure TypeScript, no Cloudflare bindings except the optional `Ai` handle.
 * Handles both English (whitespace tokenised) and Traditional Chinese
 * (no word boundaries, so we use character bigrams).
 */

export type Lang = "en" | "zh-TW";
export type Intent = "informational" | "commercial" | "transactional" | "navigational";
export type BizIntent = "sales" | "office" | "exploration" | "training";

export interface Check {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
  weight: number;
}

export interface KeywordSuggestion {
  term: string;
  lang: Lang;
  intent: Intent;
  bizIntent: BizIntent;
  rationale: string;
}

export interface AiEnrichment {
  suggestedKeywords: KeywordSuggestion[];
  zhTwTerms: string[];
  gaps: string[];
  titleIdeas: string[];
  metaDescription: string;
  cluster: string;
}

export interface AnalysisReport {
  score: number;
  grade: string;
  wordCount: number;
  charCount: number;
  cjkRatio: number;
  lang: Lang;
  primary: { term: string; count: number; density: number };
  secondary: { term: string; count: number; density: number }[];
  checks: Check[];
  headings: { level: number; text: string }[];
  internalLinks: number;
  externalLinks: number;
  candidates: string[];
  ai?: AiEnrichment;
  aiError?: string;
}

/* ------------------------------------------------------------------ */
/* Text primitives                                                     */
/* ------------------------------------------------------------------ */

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff]/;
const CJK_RUN_RE = /[\u3400-\u4dbf\u4e00-\u9fff]+/g;

const EN_STOP = new Set(
  (
    "a an the and or but if then than that this these those of in on at to for from by with without as " +
    "is are was were be been being it its you your we our they their he she his her i me my not no do does " +
    "did have has had will would can could should may might must about into over under more most other some " +
    "such only own same so too very just also there here what which who whom when where why how all any both " +
    "each few many much neither nor one two three per via"
  ).split(" ")
);

export function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function cjkBigrams(text: string): string[] {
  const runs = text.match(CJK_RUN_RE) ?? [];
  const out: string[] = [];
  for (const run of runs) {
    for (let i = 0; i < run.length - 1; i++) out.push(run.slice(i, i + 2));
  }
  return out;
}

export function countPhrase(text: string, phrase: string): number {
  if (!phrase) return 0;
  const t = text.toLowerCase();
  const p = phrase.toLowerCase().trim();
  if (!p) return 0;
  if (CJK_RE.test(p)) {
    let n = 0;
    let i = 0;
    while ((i = t.indexOf(p, i)) !== -1) {
      n++;
      i += p.length;
    }
    return n;
  }
  const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return (t.match(new RegExp(`\\b${escaped}\\b`, "g")) ?? []).length;
}

export function extractHeadings(html: string): { level: number; text: string }[] {
  const out: { level: number; text: string }[] = [];
  const re = /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const text = stripHtml(m[2]);
    if (text) out.push({ level: Number(m[1]), text });
  }
  return out;
}

export function extractLinks(html: string, origin: string) {
  let internal = 0;
  let external = 0;
  const re = /<a\s[^>]*href=["']([^"']+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const href = m[1].trim();
    if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) continue;
    if (href.startsWith("/") || href.startsWith(origin)) internal++;
    else if (/^https?:\/\//i.test(href)) external++;
  }
  return { internal, external };
}

export function readability(text: string) {
  const sentences = text.split(/[.!?。！？]+/).map((s) => s.trim()).filter(Boolean);
  const words = text.split(/\s+/).filter(Boolean);
  const avgSentence = sentences.length ? words.length / sentences.length : 0;
  const longSentences = sentences.filter((s) => (s.match(/\S+/g) ?? []).length > 28).length;
  return {
    sentences: sentences.length,
    avgSentence: Math.round(avgSentence * 10) / 10,
    longSentences,
  };
}

export function topCandidates(text: string, n = 12): string[] {
  const counts = new Map<string, number>();
  for (const w of text.toLowerCase().match(/[a-z][a-z0-9'-]{2,}/g) ?? []) {
    if (EN_STOP.has(w)) continue;
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  for (const b of cjkBigrams(text)) {
    counts.set(b, (counts.get(b) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([w]) => w);
}

export function gradeFor(score: number): string {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 60) return "D";
  return "F";
}

/* ------------------------------------------------------------------ */
/* Scoring                                                             */
/* ------------------------------------------------------------------ */

export interface AnalyzeInput {
  html: string;
  primaryKeyword: string;
  secondaryKeywords?: string[];
  title?: string;
  metaDescription?: string;
  origin?: string;
}

export function analyzeContent(input: AnalyzeInput): AnalysisReport {
  const origin = input.origin ?? "https://ddwadvisory.com";
  const text = stripHtml(input.html);
  const headings = extractHeadings(input.html);
  const links = extractLinks(input.html, origin);
  const words = text.split(/\s+/).filter(Boolean);
  const cjkChars = (text.match(/[\u3400-\u4dbf\u4e00-\u9fff]/g) ?? []).length;
  const cjkRatio = words.length + cjkChars > 0 ? cjkChars / (words.length + cjkChars) : 0;
  const lang: Lang = cjkRatio > 0.25 ? "zh-TW" : "en";

  const primaryCount = countPhrase(text, input.primaryKeyword);
  const density = words.length ? primaryCount / words.length : 0;

  const secondary = (input.secondaryKeywords ?? [])
    .map((s) => s.trim())
    .filter(Boolean)
    .map((term) => {
      const count = countPhrase(text, term);
      return { term, count, density: words.length ? Math.round((count / words.length) * 10000) / 10000 : 0 };
    });

  const candidates = topCandidates(text, 12);
  const r = readability(text);
  const title = input.title ?? "";
  const meta = input.metaDescription ?? "";

  const checks: Check[] = [];
  const push = (id: string, label: string, status: Check["status"], detail: string, weight: number) =>
    checks.push({ id, label, status, detail, weight });

  const titleLen = title.length;
  push(
    "title-len",
    "Title length",
    titleLen === 0 ? "fail" : titleLen >= 30 && titleLen <= 60 ? "pass" : "warn",
    titleLen === 0 ? "No title supplied." : `${titleLen} characters (aim 30–60).`,
    10
  );
  push(
    "title-kw",
    "Primary keyword in title",
    title && countPhrase(title, input.primaryKeyword) > 0 ? "pass" : "fail",
    title && countPhrase(title, input.primaryKeyword) > 0
      ? "Present in title."
      : "Primary keyword missing from title.",
    12
  );

  const metaLen = meta.length;
  push(
    "meta-len",
    "Meta description",
    metaLen === 0 ? "fail" : metaLen >= 120 && metaLen <= 160 ? "pass" : "warn",
    metaLen === 0 ? "No meta description." : `${metaLen} characters (aim 120–160).`,
    8
  );

  const h1s = headings.filter((h) => h.level === 1);
  push(
    "h1",
    "Single H1",
    h1s.length === 1 ? "pass" : h1s.length === 0 ? "fail" : "warn",
    `${h1s.length} H1 heading(s) found.`,
    8
  );
  const subs = headings.filter((h) => h.level >= 2).length;
  push("h2", "Subheadings (H2+)", subs >= 2 ? "pass" : "warn", `${subs} subheading(s).`, 6);

  push(
    "density",
    "Primary keyword density",
    density >= 0.005 && density <= 0.025 ? "pass" : density === 0 ? "fail" : "warn",
    `${(density * 100).toFixed(2)}% (aim 0.5–2.5%).`,
    12
  );
  push(
    "kw-first",
    "Keyword in first 100 words",
    countPhrase(words.slice(0, 100).join(" "), input.primaryKeyword) > 0 ? "pass" : "warn",
    "Primary keyword should appear early in the body.",
    6
  );

  push(
    "length",
    "Content length",
    words.length >= 900 ? "pass" : words.length >= 500 ? "warn" : "fail",
    `${words.length} words (aim 900+ for competitive B2B terms).`,
    10
  );

  push(
    "readability",
    "Sentence length",
    r.avgSentence > 0 && r.avgSentence <= 22 ? "pass" : "warn",
    `Avg ${r.avgSentence} words/sentence; ${r.longSentences} long sentence(s).`,
    6
  );

  push(
    "links",
    "Internal links",
    links.internal >= 2 ? "pass" : links.internal === 1 ? "warn" : "fail",
    `${links.internal} internal, ${links.external} external.`,
    8
  );

  push(
    "bilingual",
    "Bilingual coverage",
    lang === "en" && cjkChars === 0 ? "warn" : "pass",
    lang === "en"
      ? "English-only — add a Traditional Chinese version or summary to compete in Taiwan search."
      : "Contains Traditional Chinese.",
    8
  );

  const totalWeight = checks.reduce((s, c) => s + c.weight, 0);
  const earned = checks.reduce(
    (s, c) => s + c.weight * (c.status === "pass" ? 1 : c.status === "warn" ? 0.5 : 0),
    0
  );
  const score = Math.round((earned / totalWeight) * 100);

  return {
    score,
    grade: gradeFor(score),
    wordCount: words.length,
    charCount: text.length,
    cjkRatio: Math.round(cjkRatio * 100) / 100,
    lang,
    primary: {
      term: input.primaryKeyword,
      count: primaryCount,
      density: Math.round(density * 10000) / 10000,
    },
    secondary,
    checks,
    headings,
    internalLinks: links.internal,
    externalLinks: links.external,
    candidates,
  };
}

/* ------------------------------------------------------------------ */
/* Workers AI enrichment                                               */
/* ------------------------------------------------------------------ */

export interface AiEnv {
  AI: Ai;
}

const AI_MODEL = "@cf/meta/llama-3.1-8b-instruct-fast";

export function parseJsonLoose(raw: string): any {
  if (!raw) return null;
  let s = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start === -1 || end === -1) return null;
  s = s.slice(start, end + 1);
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

const SYSTEM_PROMPT = `You are a B2B SEO strategist for Taiwan-based mid-sized manufacturers (50-200 staff) that want to sell into, open offices in, or explore the US and Western markets. You output only valid JSON. No prose, no code fences.`;

export async function aiEnrich(
  env: AiEnv,
  content: string,
  primaryKeyword: string,
  lang: Lang
): Promise<AiEnrichment | null> {
  const excerpt = stripHtml(content).slice(0, 6000);
  const prompt = `Analyse the blog post below and return STRICT JSON matching this shape:
{
  "suggestedKeywords": [{"term": string, "lang": "en"|"zh-TW", "intent": "informational"|"commercial"|"transactional"|"navigational", "bizIntent": "sales"|"office"|"exploration"|"training", "rationale": string}],
  "zhTwTerms": [string],
  "gaps": [string],
  "titleIdeas": [string],
  "metaDescription": string,
  "cluster": string
}

Rules:
- zhTwTerms must be Traditional Chinese (Taiwan) phrasing, never Simplified, and must be terms Taiwanese manufacturers actually search for.
- Return 6-10 suggestedKeywords, mixing English and Traditional Chinese.
- gaps = topics the post should cover in order to rank, PLUS include 1 item formatted as "YouTube Title gaps = topics the post should cover in order to rank, PLUS include 1 item formatted as "YouTube Title gaps = topics the post should cover in order to rank but currently does not. Hook: <engaging title + 15-sec hook in the detected language>" and 1 item formatted as "YouTube Description gaps = topics the post should cover in order to rank but currently does not. Tags: <2-line summary + 6 comma-separated tags>". Hook: <engaging title + 15-sec hook in the detected language>" and 1 item formatted as "YouTube Description gaps = topics the post should cover in order to rank, PLUS include 1 item formatted as "YouTube Title gaps = topics the post should cover in order to rank but currently does not. Hook: <engaging title + 15-sec hook in the detected language>" and 1 item formatted as "YouTube Description gaps = topics the post should cover in order to rank but currently does not. Tags: <2-line summary + 6 comma-separated tags>". Tags: <2-line summary + 6 comma-separated tags>".
- metaDescription must be 120-160 characters.
- cluster must be exactly one of: US Market Entry, Sales & Distribution, Office & Entity Setup, Trade Compliance, Supply Chain, Manufacturing Capability, Training.

Primary keyword: ${primaryKeyword}
Detected language: ${lang}

POST:
${excerpt}`;

  const res: any = await env.AI.run(AI_MODEL as any, {
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: prompt },
    ],
    max_tokens: 1500,
    temperature: 0.3,
  });

  const raw = typeof res === "string" ? res : res?.response ?? "";
  const parsed = parseJsonLoose(raw);
  if (!parsed) return null;

  return {
    suggestedKeywords: Array.isArray(parsed.suggestedKeywords) ? parsed.suggestedKeywords : [],
    zhTwTerms: Array.isArray(parsed.zhTwTerms) ? parsed.zhTwTerms : [],
    gaps: Array.isArray(parsed.gaps) ? parsed.gaps : [],
    titleIdeas: Array.isArray(parsed.titleIdeas) ? parsed.titleIdeas : [],
    metaDescription: typeof parsed.metaDescription === "string" ? parsed.metaDescription : "",
    cluster: typeof parsed.cluster === "string" ? parsed.cluster : "",
  };
}

/* ------------------------------------------------------------------ */
/* Seed data — the keyword universe for this niche                     */
/* ------------------------------------------------------------------ */

export const SEED_CLUSTERS: { name: string; description: string }[] = [
  { name: "US Market Entry", description: "Sizing, validating and entering the US market." },
  { name: "Sales & Distribution", description: "Channels, distributors, reps and direct sales in the US." },
  { name: "Office & Entity Setup", description: "Subsidiaries, LLC / C-Corp, offices, hiring and banking." },
  { name: "Trade Compliance", description: "Tariffs, customs, certifications and export controls." },
  { name: "Supply Chain", description: "Reshoring, nearshoring and de-risking supply chains." },
  { name: "Manufacturing Capability", description: "OEM / ODM, precision manufacturing and capability proof." },
  { name: "Training", description: "Training series and international business talent." },
];

type SeedKw = {
  term: string;
  lang: Lang;
  cluster: string;
  intent: Intent;
  bizIntent: BizIntent;
  priority: number;
};

export const SEED_KEYWORDS: SeedKw[] = [
  // --- US Market Entry ---
  { term: "US market entry", lang: "en", cluster: "US Market Entry", intent: "commercial", bizIntent: "exploration", priority: 1 },
  { term: "entering the US market", lang: "en", cluster: "US Market Entry", intent: "informational", bizIntent: "exploration", priority: 1 },
  { term: "US market expansion strategy", lang: "en", cluster: "US Market Entry", intent: "informational", bizIntent: "exploration", priority: 2 },
  { term: "how to sell to US manufacturers", lang: "en", cluster: "US Market Entry", intent: "informational", bizIntent: "sales", priority: 2 },
  { term: "美國市場進入", lang: "zh-TW", cluster: "US Market Entry", intent: "commercial", bizIntent: "exploration", priority: 1 },
  { term: "進入美國市場", lang: "zh-TW", cluster: "US Market Entry", intent: "informational", bizIntent: "exploration", priority: 1 },
  { term: "美國市場拓展", lang: "zh-TW", cluster: "US Market Entry", intent: "commercial", bizIntent: "sales", priority: 2 },
  { term: "赴美投資", lang: "zh-TW", cluster: "US Market Entry", intent: "informational", bizIntent: "office", priority: 2 },

  // --- Sales & Distribution ---
  { term: "US distributor recruitment", lang: "en", cluster: "Sales & Distribution", intent: "commercial", bizIntent: "sales", priority: 1 },
  { term: "find a US distributor", lang: "en", cluster: "Sales & Distribution", intent: "transactional", bizIntent: "sales", priority: 1 },
  { term: "B2B sales channel USA", lang: "en", cluster: "Sales & Distribution", intent: "commercial", bizIntent: "sales", priority: 2 },
  { term: "manufacturer representative USA", lang: "en", cluster: "Sales & Distribution", intent: "commercial", bizIntent: "sales", priority: 2 },
  { term: "美國經銷商", lang: "zh-TW", cluster: "Sales & Distribution", intent: "commercial", bizIntent: "sales", priority: 1 },
  { term: "海外經銷通路", lang: "zh-TW", cluster: "Sales & Distribution", intent: "informational", bizIntent: "sales", priority: 2 },
  { term: "美國代理商", lang: "zh-TW", cluster: "Sales & Distribution", intent: "commercial", bizIntent: "sales", priority: 1 },
  { term: "外銷美國", lang: "zh-TW", cluster: "Sales & Distribution", intent: "informational", bizIntent: "sales", priority: 2 },

  // --- Office & Entity Setup ---
  { term: "US subsidiary setup", lang: "en", cluster: "Office & Entity Setup", intent: "commercial", bizIntent: "office", priority: 1 },
  { term: "US entity formation for foreign companies", lang: "en", cluster: "Office & Entity Setup", intent: "informational", bizIntent: "office", priority: 1 },
  { term: "Delaware C corp vs LLC", lang: "en", cluster: "Office & Entity Setup", intent: "informational", bizIntent: "office", priority: 2 },
  { term: "open a US office", lang: "en", cluster: "Office & Entity Setup", intent: "transactional", bizIntent: "office", priority: 2 },
  { term: "美國公司設立", lang: "zh-TW", cluster: "Office & Entity Setup", intent: "commercial", bizIntent: "office", priority: 1 },
  { term: "設立美國子公司", lang: "zh-TW", cluster: "Office & Entity Setup", intent: "commercial", bizIntent: "office", priority: 1 },
  { term: "美國辦事處", lang: "zh-TW", cluster: "Office & Entity Setup", intent: "informational", bizIntent: "office", priority: 2 },
  { term: "美國公司登記", lang: "zh-TW", cluster: "Office & Entity Setup", intent: "transactional", bizIntent: "office", priority: 2 },

  // --- Trade Compliance ---
  { term: "US import compliance", lang: "en", cluster: "Trade Compliance", intent: "informational", bizIntent: "sales", priority: 1 },
  { term: "US tariffs on Taiwanese goods", lang: "en", cluster: "Trade Compliance", intent: "informational", bizIntent: "exploration", priority: 1 },
  { term: "UL certification for US market", lang: "en", cluster: "Trade Compliance", intent: "commercial", bizIntent: "sales", priority: 2 },
  { term: "FDA registration Taiwan manufacturer", lang: "en", cluster: "Trade Compliance", intent: "commercial", bizIntent: "sales", priority: 2 },
  { term: "出口美國合規", lang: "zh-TW", cluster: "Trade Compliance", intent: "informational", bizIntent: "sales", priority: 1 },
  { term: "美國關稅", lang: "zh-TW", cluster: "Trade Compliance", intent: "informational", bizIntent: "exploration", priority: 1 },
  { term: "海關申報", lang: "zh-TW", cluster: "Trade Compliance", intent: "informational", bizIntent: "sales", priority: 2 },
  { term: "UL 認證", lang: "zh-TW", cluster: "Trade Compliance", intent: "commercial", bizIntent: "sales", priority: 2 },

  // --- Supply Chain ---
  { term: "supply chain diversification", lang: "en", cluster: "Supply Chain", intent: "informational", bizIntent: "exploration", priority: 1 },
  { term: "nearshoring Mexico for Taiwanese manufacturers", lang: "en", cluster: "Supply Chain", intent: "informational", bizIntent: "exploration", priority: 1 },
  { term: "China plus one strategy", lang: "en", cluster: "Supply Chain", intent: "informational", bizIntent: "exploration", priority: 2 },
  { term: "供應鏈移轉", lang: "zh-TW", cluster: "Supply Chain", intent: "informational", bizIntent: "exploration", priority: 1 },
  { term: "去風險化", lang: "zh-TW", cluster: "Supply Chain", intent: "informational", bizIntent: "exploration", priority: 2 },
  { term: "墨西哥設廠", lang: "zh-TW", cluster: "Supply Chain", intent: "informational", bizIntent: "office", priority: 1 },

  // --- Manufacturing Capability ---
  { term: "contract manufacturing Taiwan", lang: "en", cluster: "Manufacturing Capability", intent: "commercial", bizIntent: "sales", priority: 1 },
  { term: "OEM ODM Taiwan manufacturer", lang: "en", cluster: "Manufacturing Capability", intent: "commercial", bizIntent: "sales", priority: 1 },
  { term: "precision machining Taiwan", lang: "en", cluster: "Manufacturing Capability", intent: "commercial", bizIntent: "sales", priority: 2 },
  { term: "台灣代工", lang: "zh-TW", cluster: "Manufacturing Capability", intent: "commercial", bizIntent: "sales", priority: 1 },
  { term: "精密加工", lang: "zh-TW", cluster: "Manufacturing Capability", intent: "commercial", bizIntent: "sales", priority: 2 },
  { term: "金屬加工廠", lang: "zh-TW", cluster: "Manufacturing Capability", intent: "commercial", bizIntent: "sales", priority: 2 },
  { term: "塑膠射出", lang: "zh-TW", cluster: "Manufacturing Capability", intent: "commercial", bizIntent: "sales", priority: 3 },

  // --- Training ---
  { term: "US market entry training", lang: "en", cluster: "Training", intent: "commercial", bizIntent: "training", priority: 1 },
  { term: "international sales training for manufacturers", lang: "en", cluster: "Training", intent: "commercial", bizIntent: "training", priority: 1 },
  { term: "export readiness workshop", lang: "en", cluster: "Training", intent: "commercial", bizIntent: "training", priority: 2 },
  { term: "美國市場進入培訓", lang: "zh-TW", cluster: "Training", intent: "commercial", bizIntent: "training", priority: 1 },
  { term: "海外業務培訓", lang: "zh-TW", cluster: "Training", intent: "commercial", bizIntent: "training", priority: 1 },
  { term: "國際業務人才", lang: "zh-TW", cluster: "Training", intent: "informational", bizIntent: "training", priority: 2 },
];
