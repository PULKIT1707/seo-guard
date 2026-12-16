#!/usr/bin/env node
import { auditSite, diffSite } from "./checks";
import { hasErrors, printFindings, printGitHubAnnotations } from "./report";
import { captureSite, loadConfig, loadSnapshot, saveSnapshot, writeConfig } from "./snapshot";

const HELP = `seo-guard — guard against catastrophic SEO regressions

Usage:
  seo-guard init --url <prod-url> [--paths /,/about,/blog]   Create seo-guard.config.json
  seo-guard snapshot [--render]                               Capture prod baseline into .seo-guard/
  seo-guard check [--base <url>] [--json] [--render]          Diff a deploy (default: prod) against baseline
  seo-guard diff --base <url-a> --against <url-b> [--json]    Live-diff two environments (e.g. preview vs prod)

Checks: noindex leaks (meta, X-Robots-Tag, robots.txt lockout), status/redirect
regressions, canonical removal/change/hijack, hreflang loss, structured-data
(JSON-LD) loss.

Flags:
  --render   Execute JavaScript via Playwright (optional dep) before extracting.
             Can also be set permanently with "render": true in the config.
  --github   Emit GitHub Actions annotations (auto-enabled when GITHUB_ACTIONS=true).
  --json     Machine-readable output.

Exit codes: 0 = clean, 1 = regressions found, 2 = usage/config error.
`;

function getFlag(args: string[], name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : undefined;
}

function hasFlag(args: string[], name: string): boolean {
  return args.includes(`--${name}`);
}

function report(findings: import("./types").Finding[], context: string, json: boolean, github: boolean): void {
  if (json) {
    const counts = { error: 0, warning: 0, notice: 0 };
    for (const f of findings) counts[f.severity]++;
    console.log(JSON.stringify({ context, counts, findings }, null, 2));
  } else {
    printFindings(findings, context);
  }
  if (github) printGitHubAnnotations(findings);
}

function ciFlags(args: string[]): { json: boolean; github: boolean } {
  return {
    json: hasFlag(args, "json"),
    github: hasFlag(args, "github") || process.env.GITHUB_ACTIONS === "true",
  };
}

function fail(msg: string): never {
  console.error(`seo-guard: ${msg}`);
  process.exit(2);
}

async function main(): Promise<void> {
  const [cmd, ...args] = process.argv.slice(2);
  const cwd = process.cwd();

  switch (cmd) {
    case "init": {
      const url = getFlag(args, "url") ?? fail("init requires --url <prod-url>");
      try {
        new URL(url);
      } catch {
        fail(`invalid URL: ${url}`);
      }
      const paths = (getFlag(args, "paths") ?? "/").split(",").map((p) => p.trim()).filter(Boolean);
      const file = writeConfig(cwd, { prod: url, paths, snapshotDir: ".seo-guard" });
      console.log(`Created ${file} guarding ${paths.length} path(s) on ${url}`);
      console.log("Next: run `seo-guard snapshot` to capture your baseline.");
      return;
    }

    case "snapshot": {
      const config = loadConfig(cwd);
      const render = hasFlag(args, "render") || !!config.render;
      console.log(`Capturing baseline from ${config.prod} (${config.paths.length} paths${render ? ", rendered" : ""})...`);
      const snap = await captureSite(config.prod, config.paths, { render });
      const file = saveSnapshot(cwd, config, snap);
      printFindings(auditSite(snap), `baseline audit of ${config.prod}`);
      console.log(`Baseline saved to ${file} — commit it to your repo.`);
      return;
    }

    case "check": {
      const config = loadConfig(cwd);
      const { json, github } = ciFlags(args);
      const render = hasFlag(args, "render") || !!config.render;
      const base = getFlag(args, "base") ?? config.prod;
      const baseline = loadSnapshot(cwd, config);
      if (!json) console.log(`Checking ${base} (${config.paths.length} paths${render ? ", rendered" : ""})...`);
      const current = await captureSite(base, config.paths, { render });

      if (!baseline) {
        report(auditSite(current), `first-run audit of ${base}`, json, github);
        if (base === config.prod) {
          const file = saveSnapshot(cwd, config, current);
          if (!json) console.log(`No baseline existed; this run was saved as the baseline (${file}) — commit it to your repo.`);
        } else if (!json) {
          // Never save a non-prod capture as the prod baseline.
          console.log(`No baseline exists and --base is not prod; nothing saved. Run \`seo-guard snapshot\` against prod first.`);
        }
        return;
      }

      const findings = diffSite(baseline, current);
      report(findings, `${base} vs baseline (${baseline.createdAt})`, json, github);
      process.exit(hasErrors(findings) ? 1 : 0);
    }

    case "diff": {
      const config = loadConfig(cwd);
      const { json, github } = ciFlags(args);
      const render = hasFlag(args, "render") || !!config.render;
      const a = getFlag(args, "base") ?? fail("diff requires --base <url>");
      const b = getFlag(args, "against") ?? config.prod;
      if (!json) console.log(`Diffing ${a} against ${b} (${config.paths.length} paths${render ? ", rendered" : ""})...`);
      const [current, reference] = await Promise.all([
        captureSite(a, config.paths, { render }),
        captureSite(b, config.paths, { render }),
      ]);
      const findings = diffSite(reference, current);
      report(findings, `${a} vs ${b}`, json, github);
      process.exit(hasErrors(findings) ? 1 : 0);
    }

    case "help":
    case "--help":
    case "-h":
    case undefined:
      console.log(HELP);
      return;

    default:
      fail(`unknown command "${cmd}"\n\n${HELP}`);
  }
}

main().catch((err) => {
  console.error(`seo-guard: ${(err as Error).message}`);
  process.exit(2);
});
