# seo-guard

**Fail the build before a deploy destroys your organic traffic.**

A zero-infrastructure CLI + GitHub Action that catches the handful of SEO
mistakes that cost real money — before they reach production:

- 🚫 **Noindex leaks** — a staging `noindex` meta tag or `X-Robots-Tag` header ships to prod
- 🔒 **robots.txt lockouts** — `Disallow: /` for all bots goes live
- 🔁 **Status & redirect regressions** — pages that returned 200 start 404ing or redirecting
- 🔗 **Canonical breakage** — canonical tags removed, pointed at the wrong page, or hijacked to another domain
- 🌍 **hreflang loss** — language alternates dropped or retargeted
- 🧩 **Structured-data loss** — JSON-LD types (`Product`, `Article`, `FAQPage`, …) silently dropped

No server. No account. Your repo is the database: the baseline lives in
`.seo-guard/snapshot.json`, so `git log` is your audit trail.

## Quick start

```bash
npm install -g seo-guard   # or use npx seo-guard

# 1. One-time setup: pick your highest-value pages
seo-guard init --url https://your-site.com --paths /,/pricing,/blog

# 2. Capture the known-good baseline (commit the .seo-guard/ folder)
seo-guard snapshot

# 3. Before/after every deploy
seo-guard check                               # prod vs baseline
seo-guard check --base http://localhost:3000  # local build vs baseline
seo-guard diff --base https://preview-abc.vercel.app   # preview vs prod, live
```

Exit codes: `0` clean · `1` regressions found · `2` config error — so it drops
straight into any CI.

### Flags

- `--json` — machine-readable output.
- `--github` — GitHub Actions annotations (auto-enabled when `GITHUB_ACTIONS=true`),
  so findings appear inline on the PR.
- `--render` — execute JavaScript before extracting (for SPAs/heavy hydration).
  Requires the optional Playwright peer dep:
  `npm i -D playwright && npx playwright install chromium`.
  Set `"render": true` in `seo-guard.config.json` to make it permanent.
  Keep baseline and checks in the same mode — mixed modes get a warning.

## GitHub Action

```yaml
# .github/workflows/seo-guard.yml
name: SEO Guard
on:
  deployment_status:
jobs:
  check:
    if: github.event.deployment_status.state == 'success'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20 }
      - uses: <your-org>/seo-guard@v1
        with:
          base-url: ${{ github.event.deployment_status.target_url }}
```

Or simply `npx seo-guard check --base "$PREVIEW_URL"` in any pipeline.

## Claude Code skill

This repo ships a skill in [skills/seo-guard/SKILL.md](skills/seo-guard/SKILL.md).
Copy it into your project's `.claude/skills/` and Claude will run the check
before opening PRs that touch meta tags, routing, robots.txt, or structured
data — and fix what it finds, in-editor.

## How it works

`seo-guard snapshot` fetches each guarded path (no JS execution — raw HTML, the
way crawlers first see you), records status, redirect chain, robots directives,
canonical, and all JSON-LD `@type`s, and writes one JSON file. `seo-guard check`
re-fetches and diffs. Anything that was healthy in the baseline and is broken
now is an **error**; the build fails.

First run with no baseline performs a non-failing audit and saves the baseline.

### Baseline discipline

The baseline is a contract. Refresh it with `seo-guard snapshot` only when an
SEO change is intentional — the commit diff of `.seo-guard/snapshot.json` then
documents exactly what changed and when.

## Scope (deliberately small)

This is not a 180-issue site auditor. It guards the catastrophic few, checks
them deterministically, and stays quiet otherwise — so it can stay a *required*
check without crying wolf.

## Development

```bash
npm install
npm run build   # tsc → dist/
npm test        # vitest unit suite + e2e fixture server (test/e2e-server.js)
```

MIT © contributors
