import { describe, expect, it } from "vitest";
import { extractFromHtml, isNoindex, robotsTxtDisallowsAll } from "../src/extract";

const PAGE = `<!doctype html><html><head>
<title>Blue Widget — Shop</title>
<meta name="robots" content="index, follow">
<link rel="canonical" href="https://example.com/products/blue-widget">
<link rel="alternate" hreflang="en" href="https://example.com/products/blue-widget">
<link rel="alternate" hreflang="de" href="https://example.com/de/products/blue-widget">
<link rel="alternate" type="application/rss+xml" href="/feed.xml">
<script type="application/ld+json">
{"@context":"https://schema.org","@type":"Product","name":"Blue Widget",
 "offers":{"@type":"Offer","price":"19.99"}}
</script>
<script type="application/ld+json">
{"@context":"https://schema.org","@graph":[{"@type":"Organization"},{"@type":"WebSite"}]}
</script>
</head><body></body></html>`;

describe("extractFromHtml", () => {
  it("extracts title, robots meta, canonical and JSON-LD types (incl. @graph and nested offers)", () => {
    const out = extractFromHtml(PAGE);
    expect(out.title).toBe("Blue Widget — Shop");
    expect(out.robotsMeta).toBe("index, follow");
    expect(out.canonical).toBe("https://example.com/products/blue-widget");
    expect(out.jsonLdTypes).toEqual(["Offer", "Organization", "Product", "WebSite"]);
  });

  it("extracts hreflang alternates and ignores non-hreflang alternates (RSS)", () => {
    const out = extractFromHtml(PAGE);
    expect(out.hreflang).toEqual({
      en: "https://example.com/products/blue-widget",
      de: "https://example.com/de/products/blue-widget",
    });
  });

  it("returns nulls/empty for a bare page", () => {
    const out = extractFromHtml("<html><head></head><body>hi</body></html>");
    expect(out.title).toBeNull();
    expect(out.robotsMeta).toBeNull();
    expect(out.canonical).toBeNull();
    expect(out.jsonLdTypes).toEqual([]);
  });

  it("survives malformed JSON-LD", () => {
    const out = extractFromHtml(`<script type="application/ld+json">{oops</script>`);
    expect(out.jsonLdTypes).toEqual([]);
  });
});

describe("isNoindex", () => {
  it.each([
    ["noindex", true],
    ["noindex, nofollow", true],
    ["none", true],
    ["index, follow", false],
    ["nofollow", false],
    [null, false],
  ])("%s → %s", (input, expected) => {
    expect(isNoindex(input as string | null)).toBe(expected);
  });
});

describe("robotsTxtDisallowsAll", () => {
  it("detects a full lockout", () => {
    expect(robotsTxtDisallowsAll("User-agent: *\nDisallow: /")).toBe(true);
  });
  it("ignores partial disallows", () => {
    expect(robotsTxtDisallowsAll("User-agent: *\nDisallow: /admin")).toBe(false);
  });
  it("ignores lockouts scoped to a single bot", () => {
    expect(robotsTxtDisallowsAll("User-agent: BadBot\nDisallow: /")).toBe(false);
  });
  it("handles comments and blank lines", () => {
    expect(robotsTxtDisallowsAll("# staging lockout\nUser-agent: *\n\nDisallow: / # all")).toBe(true);
  });
});
