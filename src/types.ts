/** A captured SEO-relevant snapshot of a single page. */
export interface PageSnapshot {
  path: string;
  url: string;
  status: number;
  finalUrl: string;
  redirectChain: number[];
  robotsMeta: string | null;
  xRobotsTag: string | null;
  canonical: string | null;
  jsonLdTypes: string[];
  hreflang?: Record<string, string>;
  title: string | null;
  fetchedAt: string;
  rendered?: boolean;
  error?: string;
}

export interface SiteSnapshot {
  version: 1;
  baseUrl: string;
  createdAt: string;
  robotsTxtDisallowsAll: boolean;
  rendered?: boolean;
  pages: PageSnapshot[];
}

export type Severity = "error" | "warning" | "notice";

export interface Finding {
  severity: Severity;
  check: "indexability" | "canonical" | "structured-data" | "hreflang" | "fetch";
  path: string;
  message: string;
}

export interface Config {
  prod: string;
  paths: string[];
  snapshotDir: string;
  render?: boolean;
}
