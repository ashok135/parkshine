import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function parseCssVariables(cssContent: string): Record<string, string> {
  const vars: Record<string, string> = {};
  const rootMatch = cssContent.match(/:root\s*\{([\s\S]*?)\}/);
  if (!rootMatch) return vars;

  for (const match of rootMatch[1].matchAll(/--([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    vars[match[1]] = match[2].toUpperCase();
  }
  return vars;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function srgbToLinear(channel: number): number {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(srgbToLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("WCAG 2.1 AA contrast compliance for globals.css design tokens", () => {
  const globalsPath = path.resolve(process.cwd(), "src/app/globals.css");
  const css = fs.readFileSync(globalsPath, "utf8");
  const tokens = parseCssVariables(css);

  const requiredNormalTextPairings: Array<[string, string, string]> = [
    ["foreground", "background", "body text on page background"],
    ["foreground", "surface", "primary text on card surface"],
    ["foreground", "surface-muted", "primary text on muted chip/surface"],
    ["muted", "surface", "secondary text on card surface"],
    ["muted", "background", "secondary text on page background"],
    ["muted", "surface-muted", "secondary text on muted chip/surface"],
    ["muted-light", "surface", "tertiary text on card surface"],
    ["muted-light", "background", "tertiary text on page background"],
    ["muted-light", "surface-muted", "tertiary text on muted surface"],
    ["brand-foreground", "brand", "button label on primary brand button"],
    ["brand-foreground", "brand-hover", "button label on hovered brand button"],
    ["brand", "surface", "brand text/price on card surface"],
    ["brand", "brand-soft", "brand badge text on brand-soft pill"],
    ["accent", "surface", "accent text on card surface"],
    ["accent", "background", "accent text on page background"],
    ["accent", "accent-soft", "accent badge text on accent-soft pill"],
    ["warning", "warning-soft", "warning badge text on warning-soft pill"],
    ["success", "success-soft", "success badge text on success-soft pill"],
    ["danger", "danger-soft", "danger badge text on danger-soft pill"],
  ];

  it.each(requiredNormalTextPairings)(
    "meets WCAG 2.1 AA (>= 4.5:1) for --%s on --%s (%s)",
    (fgKey, bgKey) => {
      const fg = tokens[fgKey];
      const bg = tokens[bgKey];
      expect(fg, `Missing CSS variable --${fgKey}`).toBeDefined();
      expect(bg, `Missing CSS variable --${bgKey}`).toBeDefined();

      const ratio = contrastRatio(fg, bg);
      expect(
        ratio,
        `Contrast ratio for --${fgKey} (${fg}) on --${bgKey} (${bg}) is ${ratio.toFixed(2)}:1, expected >= 4.5:1`
      ).toBeGreaterThanOrEqual(4.5);
    }
  );
});
