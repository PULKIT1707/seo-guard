import { parse } from "node-html-parser";

export interface ExtractedHtml {
  robotsMeta: string | null;
  canonical: string | null;
  jsonLdTypes: string[];
  hreflang: Record<string, string>;
  title: string | null;
}

/** Collect every @type found in a JSON-LD value, recursing into @graph, arrays and nested objects. */
function collectTypes(value: unknown, out: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) collectTypes(item, out);
    return;
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const t = obj["@type"];
    if (typeof t === "string") out.add(t);
    if (Array.isArray(t)) for (const x of t) if (typeof x === "string") out.add(x);
    if (obj["@graph"]) collectTypes(obj["@graph"], out);
    // Recurse one level into common nesting (e.g. mainEntity) without walking huge trees.
    for (const key of ["mainEntity", "itemListElement", "offers", "author", "publisher"]) {
      if (obj[key]) collectTypes(obj[key], out);
    }
  }
}

/** Extract SEO-relevant signals from raw HTML. */
export function extractFromHtml(html: string): ExtractedHtml {
  const root = parse(html, { comment: false });

  const robotsMetaEl = root.querySelector('meta[name="robots" i]');
  const robotsMeta = robotsMetaEl?.getAttribute("content")?.trim().toLowerCase() ?? null;

  const canonicalEl = root.querySelector('link[rel="canonical" i]');
  const canonical = canonicalEl?.getAttribute("href")?.trim() ?? null;

  const title = root.querySelector("title")?.text.trim() ?? null;

  const hreflang: Record<string, string> = {};
  for (const link of root.querySelectorAll('link[rel="alternate" i]')) {
    const lang = link.getAttribute("hreflang")?.trim().toLowerCase();
    const href = link.getAttribute("href")?.trim();
    if (lang && href) hreflang[lang] = href;
  }

  const types = new Set<string>();
  for (const script of root.querySelectorAll('script[type="application/ld+json" i]')) {
    try {
      collectTypes(JSON.parse(script.text), types);
    } catch {
      // Malformed JSON-LD contributes no types; the loss will surface in the diff.
    }
  }

  return { robotsMeta, canonical, jsonLdTypes: [...types].sort(), hreflang, title };
}

/** True when a robots directive string (meta or X-Robots-Tag) blocks indexing. */
export function isNoindex(directive: string | null): boolean {
  if (!directive) return false;
  return /\bnoindex\b|\bnone\b/i.test(directive);
}

/** True when robots.txt blocks the whole site for all user agents. */
export function robotsTxtDisallowsAll(body: string): boolean {
  const lines = body.split(/\r?\n/).map((l) => l.replace(/#.*$/, "").trim());
  let appliesToAll = false;
  for (const line of lines) {
    const ua = line.match(/^user-agent:\s*(.+)$/i);
    if (ua) {
      appliesToAll = ua[1].trim() === "*";
      continue;
    }
    if (!appliesToAll) continue;
    const dis = line.match(/^disallow:\s*(.*)$/i);
    if (dis && dis[1].trim() === "/") return true;
  }
  return false;
}
