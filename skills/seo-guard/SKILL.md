---
name: seo-guard
description: Guard against catastrophic SEO regressions before they ship. Use before opening a PR, after changing meta tags, canonicals, robots.txt, structured data (JSON-LD), redirects, route handling, or any layout/head component — or when the user asks to check SEO, run seo-guard, or verify a deploy won't hurt search traffic.
---

# seo-guard

Catch the SEO mistakes that silently destroy organic traffic: noindex leaks,
robots.txt lockouts, status/redirect regressions, canonical breakage/hijacks,
hreflang loss, and structured-data (JSON-LD) loss. The CLI diffs the current
state of guarded pages against a committed baseline in `.seo-guard/snapshot.json`.

Useful flags: `--json` (machine-readable, easiest to act on), `--render`
(JS execution via optional Playwright, for SPA/hydration-dependent tags),
`--github` (PR annotations; auto-on in Actions).

## When to run

Run `seo-guard check` BEFORE opening a PR whenever a change touches any of:
- `<head>` contents, meta tags, layout or document components
- robots.txt, sitemap generation, middleware/redirects, route definitions
- JSON-LD / structured data, canonical logic
- framework config that affects rendering (e.g. next.config, SSR settings)

## Commands

All commands run from the directory containing `seo-guard.config.json`.

```bash
seo-guard init --url https://example.com --paths /,/about,/blog   # one-time setup
seo-guard snapshot                 # capture/refresh the prod baseline (commit the result)
seo-guard check                    # diff prod against the committed baseline
seo-guard check --base http://localhost:3000       # diff a local/preview build against baseline
seo-guard diff --base <preview-url> --against <prod-url>   # live-diff two environments
```

Exit codes: 0 clean, 1 regressions found, 2 config/usage error.
If the CLI is not installed, use `npx --yes seo-guard <cmd>` or run
`node dist/cli.js` from a local checkout.

## How to act on findings

1. **NOINDEX LEAK / ROBOTS.TXT LOCKOUT (error)** — highest priority. Find where
   the directive is injected (meta tag in a layout/head component, an
   `X-Robots-Tag` header in middleware or server config, or robots.txt
   generation). Staging configs leaking to prod are the most common cause. Fix
   it in code; never "fix" it by editing the snapshot.
2. **Status/redirect regression (error)** — inspect routing/middleware changes
   (trailing slashes and locale redirects are frequent culprits). A page that
   starts redirecting to itself or 404ing loses its rankings.
3. **Canonical removed/changed (error)** — locate the canonical tag source
   (often a shared SEO/head component). Verify the new value is intentional; a
   templated canonical pointing every page at the homepage is a classic bug.
4. **Structured data lost (error)** — find the JSON-LD emitter for the lost
   `@type`. Common cause: a refactor dropped the `<script
   type="application/ld+json">` block or broke its JSON serialization.
5. **Warnings/notices** — report them to the user; fix only if asked.

After fixing, re-run the same check and confirm exit code 0 before opening the PR.

## Baseline discipline

- The baseline is the contract. Update it (`seo-guard snapshot`) only when an
  SEO-relevant change is *intentional*, and say so in the commit message.
- Never edit `.seo-guard/snapshot.json` by hand to make a check pass.
- If no config exists yet, offer to set it up: pick the highest-value pages
  (home, top products/posts, key landing pages) as `--paths`.
