import type { Finding } from "./types";

const COLORS = {
  error: "\x1b[31m",
  warning: "\x1b[33m",
  notice: "\x1b[36m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  green: "\x1b[32m",
  reset: "\x1b[0m",
};

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code: string, s: string) => (useColor ? code + s + COLORS.reset : s);

const ICONS: Record<Finding["severity"], string> = {
  error: "✖",
  warning: "⚠",
  notice: "ℹ",
};

export function printFindings(findings: Finding[], context: string): void {
  console.log(c(COLORS.bold, `\nseo-guard — ${context}\n`));

  if (findings.length === 0) {
    console.log(c(COLORS.green, "✔ No SEO regressions detected.\n"));
    return;
  }

  const order: Finding["severity"][] = ["error", "warning", "notice"];
  for (const sev of order) {
    for (const f of findings.filter((x) => x.severity === sev)) {
      const color = COLORS[sev];
      console.log(`${c(color, ICONS[sev])} ${c(COLORS.bold, f.path)} ${c(COLORS.dim, `[${f.check}]`)}`);
      console.log(`  ${c(color, f.message)}\n`);
    }
  }

  const counts = order
    .map((s) => [s, findings.filter((f) => f.severity === s).length] as const)
    .filter(([, n]) => n > 0)
    .map(([s, n]) => `${n} ${s}${n > 1 ? "s" : ""}`)
    .join(", ");
  console.log(c(COLORS.bold, `Summary: ${counts}\n`));
}

export function hasErrors(findings: Finding[]): boolean {
  return findings.some((f) => f.severity === "error");
}

/** Escape per GitHub Actions workflow-command rules. */
function ghEscape(s: string): string {
  return s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

/** Format findings as GitHub Actions annotations (::error/::warning/::notice). */
export function formatGitHubAnnotations(findings: Finding[]): string[] {
  return findings.map(
    (f) => `::${f.severity} title=${ghEscape(`seo-guard ${f.check}`)}::${ghEscape(`${f.path}: ${f.message}`)}`
  );
}

export function printGitHubAnnotations(findings: Finding[]): void {
  for (const line of formatGitHubAnnotations(findings)) console.log(line);
}
