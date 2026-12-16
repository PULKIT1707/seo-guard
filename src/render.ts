import { extractFromHtml } from "./extract";
import { joinUrl, UA } from "./fetcher";
import type { PageSnapshot } from "./types";

const NAV_TIMEOUT_MS = 20_000;

export interface Renderer {
  capture(baseUrl: string, path: string): Promise<PageSnapshot>;
  close(): Promise<void>;
}

/**
 * JS-rendering capture via Playwright. Playwright is an optional dependency:
 * loaded dynamically so the base install stays light.
 */
export async function createRenderer(): Promise<Renderer> {
  // Typed loosely so TypeScript compiles without playwright installed (it's optional).
  let chromium: any;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    chromium = require("playwright").chromium;
  } catch {
    throw new Error(
      "--render requires Playwright. Install it with:\n  npm i -D playwright && npx playwright install chromium"
    );
  }
  const browser = await chromium.launch({ headless: true });

  return {
    async capture(baseUrl: string, path: string): Promise<PageSnapshot> {
      const url = joinUrl(baseUrl, path);
      const page = await browser.newPage({ userAgent: UA });
      try {
        const resp = await page.goto(url, { waitUntil: "load", timeout: NAV_TIMEOUT_MS });
        // Give late JS (hydration, injected meta) a moment without hanging on long-polling.
        await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});

        // Reconstruct the redirect chain from the final request backwards.
        const chain: number[] = [];
        if (resp) {
          const requests: any[] = [];
          for (let req: any = resp.request(); req; req = req.redirectedFrom()) {
            requests.unshift(req);
          }
          for (const req of requests) {
            const r = await req.response();
            chain.push(r ? r.status() : 0);
          }
        }

        const html = await page.content();
        const xRobotsTag = resp ? await resp.headerValue("x-robots-tag") : null;
        return {
          path,
          url,
          status: resp?.status() ?? 0,
          finalUrl: page.url(),
          redirectChain: chain.length > 0 ? chain : [resp?.status() ?? 0],
          xRobotsTag: xRobotsTag ? xRobotsTag.toLowerCase() : null,
          ...extractFromHtml(html),
          rendered: true,
          fetchedAt: new Date().toISOString(),
        };
      } catch (err) {
        return {
          path,
          url,
          status: 0,
          finalUrl: url,
          redirectChain: [],
          robotsMeta: null,
          xRobotsTag: null,
          canonical: null,
          jsonLdTypes: [],
          hreflang: {},
          title: null,
          rendered: true,
          fetchedAt: new Date().toISOString(),
          error: (err as Error).message,
        };
      } finally {
        await page.close();
      }
    },
    async close(): Promise<void> {
      await browser.close();
    },
  };
}
