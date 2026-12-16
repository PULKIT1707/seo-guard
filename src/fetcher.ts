import { extractFromHtml, robotsTxtDisallowsAll } from "./extract";
import type { PageSnapshot } from "./types";

export const UA = "seo-guard/0.2 (+https://github.com/seo-guard/seo-guard)";
const MAX_REDIRECTS = 5;
const FETCH_TIMEOUT_MS = 15_000;

export function joinUrl(base: string, path: string): string {
  return new URL(path, base.endsWith("/") ? base : base + "/").toString();
}

/** Fetch a page without auto-following redirects, recording the status chain. */
export async function fetchPage(baseUrl: string, path: string): Promise<PageSnapshot> {
  const url = joinUrl(baseUrl, path);
  const chain: number[] = [];
  let current = url;

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await fetch(current, {
        redirect: "manual",
        headers: { "user-agent": UA, accept: "text/html,*/*" },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      chain.push(res.status);

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) break;
        current = new URL(loc, current).toString();
        continue;
      }

      const xRobotsTag = res.headers.get("x-robots-tag");
      const html = res.ok ? await res.text() : "";
      const extracted = extractFromHtml(html);
      return {
        path,
        url,
        status: res.status,
        finalUrl: current,
        redirectChain: chain,
        xRobotsTag: xRobotsTag ? xRobotsTag.toLowerCase() : null,
        ...extracted,
        fetchedAt: new Date().toISOString(),
      };
    }
    return emptySnapshot(path, url, chain, `redirect chain exceeded ${MAX_REDIRECTS} hops`);
  } catch (err) {
    return emptySnapshot(path, url, chain, (err as Error).message);
  }
}

function emptySnapshot(path: string, url: string, chain: number[], error: string): PageSnapshot {
  return {
    path,
    url,
    status: chain[chain.length - 1] ?? 0,
    finalUrl: url,
    redirectChain: chain,
    robotsMeta: null,
    xRobotsTag: null,
    canonical: null,
    jsonLdTypes: [],
    hreflang: {},
    title: null,
    fetchedAt: new Date().toISOString(),
    error,
  };
}

/** Check whether robots.txt disallows the entire site. Missing robots.txt is fine. */
export async function fetchRobotsTxtDisallowsAll(baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(joinUrl(baseUrl, "/robots.txt"), {
      headers: { "user-agent": UA },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return false;
    return robotsTxtDisallowsAll(await res.text());
  } catch {
    return false;
  }
}
