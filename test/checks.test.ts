import { describe, expect, it } from "vitest";
import { auditSite, diffPage, diffSite } from "../src/checks";
import { formatGitHubAnnotations } from "../src/report";
import type { PageSnapshot, SiteSnapshot } from "../src/types";

function page(overrides: Partial<PageSnapshot> = {}): PageSnapshot {
  return {
    path: "/products/widget",
    url: "https://example.com/products/widget",
    status: 200,
    finalUrl: "https://example.com/products/widget",
    redirectChain: [200],
    robotsMeta: "index, follow",
    xRobotsTag: null,
    canonical: "https://example.com/products/widget",
    jsonLdTypes: ["Product", "Offer"],
    title: "Widget",
    fetchedAt: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function site(pages: PageSnapshot[], robotsTxtDisallowsAll = false): SiteSnapshot {
  return { version: 1, baseUrl: "https://example.com", createdAt: "2026-01-01T00:00:00Z", robotsTxtDisallowsAll, pages };
}

describe("diffPage — indexability", () => {
  it("flags a noindex leak via meta as error", () => {
    const findings = diffPage(page(), page({ robotsMeta: "noindex, nofollow" }));
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe("error");
    expect(findings[0].message).toMatch(/NOINDEX LEAK/);
  });

  it("flags a noindex leak via X-Robots-Tag header", () => {
    const findings = diffPage(page(), page({ xRobotsTag: "noindex" }));
    expect(findings[0].message).toMatch(/X-Robots-Tag/);
  });

  it("flags a 200 → 404 regression", () => {
    const findings = diffPage(page(), page({ status: 404, redirectChain: [404] }));
    expect(findings[0].message).toMatch(/200 → 404/);
  });

  it("flags a new redirect on a previously direct page", () => {
    const findings = diffPage(
      page(),
      page({ status: 200, redirectChain: [308, 200], finalUrl: "https://example.com/products/widget/" })
    );
    expect(findings[0].message).toMatch(/now redirects/);
  });

  it("is silent when a noindex page stays noindex", () => {
    const noindexed = page({ robotsMeta: "noindex" });
    expect(diffPage(noindexed, noindexed)).toHaveLength(0);
  });
});

describe("diffPage — canonical", () => {
  it("flags canonical removal", () => {
    const findings = diffPage(page(), page({ canonical: null }));
    expect(findings[0].message).toMatch(/canonical tag removed/);
  });

  it("flags canonical path change", () => {
    const findings = diffPage(page(), page({ canonical: "https://example.com/other-page" }));
    expect(findings[0].message).toMatch(/canonical changed/);
  });

  it("flags a preview canonical leaking onto a prod page", () => {
    const findings = diffPage(page(), page({ canonical: "https://preview.example.com/products/widget" }));
    expect(findings).toHaveLength(1);
    expect(findings[0].message).toMatch(/CANONICAL HIJACK/);
  });

  it("ignores trailing-slash differences", () => {
    const findings = diffPage(page(), page({ canonical: "https://example.com/products/widget/" }));
    expect(findings).toHaveLength(0);
  });

  it("flags a cross-domain canonical hijack even when the path matches", () => {
    const findings = diffPage(page(), page({ canonical: "https://evil.com/products/widget" }));
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe("error");
    expect(findings[0].message).toMatch(/CANONICAL HIJACK/);
  });

  it("does not flag a hijack when the canonical follows the current page host (preview env)", () => {
    const current = page({
      url: "https://preview.example.com/products/widget",
      canonical: "https://preview.example.com/products/widget",
    });
    expect(diffPage(page(), current)).toHaveLength(0);
  });
});

describe("diffPage — hreflang", () => {
  const withHl = (hl: Record<string, string>) => page({ hreflang: hl });
  const full = { en: "https://example.com/products/widget", de: "https://example.com/de/products/widget" };

  it("flags lost hreflang alternates", () => {
    const findings = diffPage(withHl(full), withHl({ en: full.en }));
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe("error");
    expect(findings[0].message).toMatch(/hreflang alternates lost: de/);
  });

  it("flags a changed hreflang target path", () => {
    const findings = diffPage(withHl(full), withHl({ ...full, de: "https://example.com/de/other" }));
    expect(findings[0].message).toMatch(/hreflang\[de\] changed/);
  });

  it("tolerates host swaps (preview) and added languages", () => {
    const findings = diffPage(
      withHl(full),
      withHl({
        en: "https://preview.example.com/products/widget",
        de: "https://preview.example.com/de/products/widget",
        fr: "https://preview.example.com/fr/products/widget",
      })
    );
    expect(findings).toHaveLength(0);
  });

  it("is silent when neither side has hreflang (legacy snapshots too)", () => {
    expect(diffPage(page({ hreflang: undefined }), page())).toHaveLength(0);
  });
});

describe("diffPage — structured data", () => {
  it("flags lost JSON-LD types", () => {
    const findings = diffPage(page(), page({ jsonLdTypes: ["Offer"] }));
    expect(findings[0].severity).toBe("error");
    expect(findings[0].message).toMatch(/structured data lost: Product/);
  });

  it("allows added types", () => {
    const findings = diffPage(page(), page({ jsonLdTypes: ["Product", "Offer", "FAQPage"] }));
    expect(findings).toHaveLength(0);
  });
});

describe("diffPage — broken baseline", () => {
  it("warns instead of comparing when the baseline itself failed to fetch", () => {
    const badBaseline = page({ error: "timeout", status: 0, robotsMeta: null, canonical: null, jsonLdTypes: [] });
    const findings = diffPage(badBaseline, page({ robotsMeta: "noindex" }));
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe("warning");
    expect(findings[0].message).toMatch(/baseline for this path was captured with an error/);
  });
});

describe("diffSite", () => {
  it("flags a robots.txt lockout introduced on the whole site", () => {
    const findings = diffSite(site([page()]), site([page()], true));
    expect(findings[0].message).toMatch(/ROBOTS.TXT LOCKOUT/);
  });

  it("warns about current paths that have no baseline entry", () => {
    const newPage = page({ path: "/pricing", url: "https://example.com/pricing" });
    const findings = diffSite(site([page()]), site([page(), newPage]));
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe("warning");
    expect(findings[0].path).toBe("/pricing");
    expect(findings[0].message).toMatch(/no baseline yet/);
  });

  it("flags unfetchable pages as errors", () => {
    const broken = page({ error: "fetch failed" });
    const findings = diffSite(site([page()]), site([broken]));
    expect(findings[0].check).toBe("fetch");
    expect(findings[0].severity).toBe("error");
  });
});

describe("diffSite — render mode", () => {
  it("warns when render mode differs between baseline and current", () => {
    const rendered = { ...site([page()]), rendered: true };
    const findings = diffSite(site([page()]), rendered);
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe("warning");
    expect(findings[0].message).toMatch(/render mode differs/);
  });
});

describe("formatGitHubAnnotations", () => {
  it("emits escaped workflow commands", () => {
    const lines = formatGitHubAnnotations([
      { severity: "error", check: "indexability", path: "/a", message: "line1\nline2 100%" },
      { severity: "notice", check: "canonical", path: "/b", message: "ok" },
    ]);
    expect(lines[0]).toBe("::error title=seo-guard indexability::/a: line1%0Aline2 100%25");
    expect(lines[1]).toBe("::notice title=seo-guard canonical::/b: ok");
  });
});

describe("auditSite (first run, no baseline)", () => {
  it("reports current hazards as warnings/notices, never errors", () => {
    const findings = auditSite(site([page({ robotsMeta: "noindex", canonical: null, jsonLdTypes: [] })], true));
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.every((f) => f.severity !== "error")).toBe(true);
  });
});
