import * as fs from "fs";
import * as path from "path";
import { fetchPage, fetchRobotsTxtDisallowsAll } from "./fetcher";
import type { Config, SiteSnapshot } from "./types";

const CONFIG_FILE = "seo-guard.config.json";

export function loadConfig(cwd: string): Config {
  const file = path.join(cwd, CONFIG_FILE);
  if (!fs.existsSync(file)) {
    throw new Error(`${CONFIG_FILE} not found. Run \`seo-guard init --url <prod-url> --paths /,/about\` first.`);
  }
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!raw.prod || !Array.isArray(raw.paths) || raw.paths.length === 0) {
    throw new Error(`${CONFIG_FILE} must contain "prod" (string) and "paths" (non-empty array).`);
  }
  return {
    prod: raw.prod,
    paths: raw.paths,
    snapshotDir: raw.snapshotDir ?? ".seo-guard",
    render: raw.render === true,
  };
}

export function writeConfig(cwd: string, config: Config): string {
  const file = path.join(cwd, CONFIG_FILE);
  fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\n");
  return file;
}

export function snapshotFile(cwd: string, config: Config): string {
  return path.join(cwd, config.snapshotDir, "snapshot.json");
}

export function loadSnapshot(cwd: string, config: Config): SiteSnapshot | null {
  const file = snapshotFile(cwd, config);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8")) as SiteSnapshot;
}

export function saveSnapshot(cwd: string, config: Config, snap: SiteSnapshot): string {
  const file = snapshotFile(cwd, config);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(snap, null, 2) + "\n");
  return file;
}

/** Crawl all configured paths on a base URL with limited concurrency. */
export async function captureSite(
  baseUrl: string,
  paths: string[],
  opts: { render?: boolean } = {}
): Promise<SiteSnapshot> {
  const CONCURRENCY = opts.render ? 3 : 5;
  const pages: SiteSnapshot["pages"] = new Array(paths.length);
  let next = 0;

  const renderer = opts.render ? await (await import("./render")).createRenderer() : null;
  const capture = renderer ? renderer.capture.bind(renderer) : fetchPage;

  async function worker(): Promise<void> {
    while (next < paths.length) {
      const i = next++;
      pages[i] = await capture(baseUrl, paths[i]);
    }
  }

  try {
    const [robotsTxtDisallowsAll] = await Promise.all([
      fetchRobotsTxtDisallowsAll(baseUrl),
      ...Array.from({ length: Math.min(CONCURRENCY, paths.length) }, worker),
    ]);

    return {
      version: 1,
      baseUrl,
      createdAt: new Date().toISOString(),
      robotsTxtDisallowsAll,
      rendered: !!opts.render,
      pages,
    };
  } finally {
    await renderer?.close();
  }
}
