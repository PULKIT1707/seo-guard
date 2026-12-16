import { isNoindex } from "./extract";
import type { Finding, PageSnapshot, SiteSnapshot } from "./types";

function pathOf(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname.replace(/\/+$/, "") || "/";
  } catch {
    return url;
  }
}

/** Canonical comparison that ignores host (so preview vs prod bases compare cleanly) and trailing slashes. */
function canonicalsDiffer(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a !== b;
  return pathOf(a) !== pathOf(b);
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

/**
 * Canonical hijack: the canonical used to point at the page's own host and now
 * points at a third host (not the page's current host either, so preview-vs-prod
 * host swaps stay clean).
 */
function canonicalHijacked(baseline: PageSnapshot, current: PageSnapshot): boolean {
  if (!baseline.canonical || !current.canonical) return false;
  const wasSelfHost = hostOf(baseline.canonical) === hostOf(baseline.url);
  const nowForeign =
    hostOf(current.canonical) !== hostOf(current.url) && hostOf(current.canonical) !== hostOf(baseline.url);
  return wasSelfHost && nowForeign;
}

/** Diff one page against its baseline. The baseline is the source of truth for "what must not break". */
export function diffPage(baseline: PageSnapshot, current: PageSnapshot): Finding[] {
  const findings: Finding[] = [];
  const p = baseline.path;

  if (baseline.error) {
    findings.push({
      severity: "warning",
      check: "fetch",
      path: p,
      message: `baseline for this path was captured with an error (${baseline.error}) — run \`seo-guard snapshot\` to refresh it`,
    });
    return findings;
  }

  if (current.error) {
    findings.push({
      severity: "error",
      check: "fetch",
      path: p,
      message: `page could not be fetched: ${current.error}`,
    });
    return findings;
  }

  // --- Check 1: indexability -------------------------------------------------
  if (baseline.status >= 200 && baseline.status < 300) {
    if (current.status >= 400) {
      findings.push({
        severity: "error",
        check: "indexability",
        path: p,
        message: `status regressed ${baseline.status} → ${current.status}`,
      });
    } else if (current.redirectChain.length > 1 && baseline.redirectChain.length <= 1) {
      findings.push({
        severity: "error",
        check: "indexability",
        path: p,
        message: `page now redirects (${current.redirectChain.join(" → ")}) to ${current.finalUrl}`,
      });
    }
  }

  const wasIndexable = !isNoindex(baseline.robotsMeta) && !isNoindex(baseline.xRobotsTag);
  const metaNoindexNow = isNoindex(current.robotsMeta);
  const headerNoindexNow = isNoindex(current.xRobotsTag);
  if (wasIndexable && (metaNoindexNow || headerNoindexNow)) {
    const source = metaNoindexNow ? `meta robots="${current.robotsMeta}"` : `X-Robots-Tag: ${current.xRobotsTag}`;
    findings.push({
      severity: "error",
      check: "indexability",
      path: p,
      message: `NOINDEX LEAK: page was indexable, now blocked via ${source}`,
    });
  }

  // --- Check 2: canonical ----------------------------------------------------
  if (baseline.canonical && !current.canonical) {
    findings.push({
      severity: "error",
      check: "canonical",
      path: p,
      message: `canonical tag removed (was ${baseline.canonical})`,
    });
  } else if (canonicalHijacked(baseline, current)) {
    findings.push({
      severity: "error",
      check: "canonical",
      path: p,
      message: `CANONICAL HIJACK: canonical now points to a different domain: ${baseline.canonical} → ${current.canonical}`,
    });
  } else if (baseline.canonical && current.canonical && canonicalsDiffer(baseline.canonical, current.canonical)) {
    findings.push({
      severity: "error",
      check: "canonical",
      path: p,
      message: `canonical changed: ${baseline.canonical} → ${current.canonical}`,
    });
  } else if (!baseline.canonical && current.canonical && canonicalsDiffer(current.canonical, current.url)) {
    findings.push({
      severity: "warning",
      check: "canonical",
      path: p,
      message: `new canonical points away from the page: ${current.canonical}`,
    });
  }

  // --- Check 3: hreflang -------------------------------------------------------
  const baseHl = baseline.hreflang ?? {};
  const curHl = current.hreflang ?? {};
  const lostLangs = Object.keys(baseHl).filter((lang) => !(lang in curHl));
  if (lostLangs.length > 0) {
    findings.push({
      severity: "error",
      check: "hreflang",
      path: p,
      message: `hreflang alternates lost: ${lostLangs.join(", ")}`,
    });
  }
  for (const lang of Object.keys(baseHl)) {
    if (lang in curHl && canonicalsDiffer(baseHl[lang], curHl[lang])) {
      findings.push({
        severity: "error",
        check: "hreflang",
        path: p,
        message: `hreflang[${lang}] changed: ${baseHl[lang]} → ${curHl[lang]}`,
      });
    }
  }

  // --- Check 4: structured data ----------------------------------------------
  const lostTypes = baseline.jsonLdTypes.filter((t) => !current.jsonLdTypes.includes(t));
  if (lostTypes.length > 0) {
    findings.push({
      severity: "error",
      check: "structured-data",
      path: p,
      message: `structured data lost: ${lostTypes.join(", ")}`,
    });
  }

  return findings;
}

/** Diff a whole site snapshot against a baseline. */
export function diffSite(baseline: SiteSnapshot, current: SiteSnapshot): Finding[] {
  const findings: Finding[] = [];

  if (!!baseline.rendered !== !!current.rendered) {
    findings.push({
      severity: "warning",
      check: "fetch",
      path: "*",
      message: `render mode differs from baseline (baseline ${baseline.rendered ? "rendered" : "raw"}, current ${
        current.rendered ? "rendered" : "raw"
      }) — results may be noisy; re-snapshot in the same mode`,
    });
  }

  if (!baseline.robotsTxtDisallowsAll && current.robotsTxtDisallowsAll) {
    findings.push({
      severity: "error",
      check: "indexability",
      path: "/robots.txt",
      message: "ROBOTS.TXT LOCKOUT: robots.txt now disallows the entire site (Disallow: / for *)",
    });
  }

  const byPath = new Map(current.pages.map((pg) => [pg.path, pg]));
  for (const basePage of baseline.pages) {
    const cur = byPath.get(basePage.path);
    if (!cur) {
      findings.push({
        severity: "warning",
        check: "fetch",
        path: basePage.path,
        message: "path present in baseline but not in current crawl",
      });
      continue;
    }
    findings.push(...diffPage(basePage, cur));
  }

  // Paths crawled now but absent from the baseline (added to config after the
  // last snapshot) are unguarded — surface that instead of silently skipping.
  const baselinePaths = new Set(baseline.pages.map((pg) => pg.path));
  for (const cur of current.pages) {
    if (!baselinePaths.has(cur.path)) {
      findings.push({
        severity: "warning",
        check: "fetch",
        path: cur.path,
        message: "path has no baseline yet (added after the last snapshot?) — run `seo-guard snapshot` to guard it",
      });
    }
  }
  return findings;
}

/** First-run audit of a snapshot with no baseline: surface existing hazards as warnings. */
export function auditSite(site: SiteSnapshot): Finding[] {
  const findings: Finding[] = [];
  if (site.robotsTxtDisallowsAll) {
    findings.push({
      severity: "warning",
      check: "indexability",
      path: "/robots.txt",
      message: "robots.txt currently disallows the entire site",
    });
  }
  for (const pg of site.pages) {
    if (pg.error) {
      findings.push({ severity: "warning", check: "fetch", path: pg.path, message: `fetch failed: ${pg.error}` });
      continue;
    }
    if (isNoindex(pg.robotsMeta) || isNoindex(pg.xRobotsTag)) {
      findings.push({ severity: "warning", check: "indexability", path: pg.path, message: "page is currently noindex" });
    }
    if (!pg.canonical) {
      findings.push({ severity: "notice", check: "canonical", path: pg.path, message: "no canonical tag" });
    }
    if (pg.jsonLdTypes.length === 0) {
      findings.push({ severity: "notice", check: "structured-data", path: pg.path, message: "no structured data (JSON-LD)" });
    }
  }
  return findings;
}
