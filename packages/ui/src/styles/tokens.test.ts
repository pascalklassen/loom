// Every text-on-surface pair the kit uses meets WCAG AA (4.5:1) in both themes,
// read from tokens.css itself so the check can't drift from the values.

import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8");

type Rgb = readonly [number, number, number];

/** `--name: oklch(L C H)` declarations inside the block opened by `selector {`. */
function tokens(selector: string): Map<string, Rgb> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no ${selector} block in tokens.css`);
  const block = css.slice(start, css.indexOf("}", start));
  const found = new Map<string, Rgb>();
  for (const match of block.matchAll(/--([\w-]+):\s*oklch\(([^)]+)\)/g)) {
    const [, name, args] = match;
    const [l, c, h, alpha] = args!.split(/[\s/]+/).map((part: string) => Number.parseFloat(part));
    // Translucent tokens (borders, inputs) are never a text pair.
    if (alpha !== undefined) continue;
    found.set(name!, oklchToLinearSrgb(l!, c!, h!));
  }
  return found;
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));

/** OKLCH to linear sRGB (Björn Ottosson's OKLab matrices), clamped to gamut. */
function oklchToLinearSrgb(l: number, c: number, hue: number): Rgb {
  const a = c * Math.cos((hue * Math.PI) / 180);
  const b = c * Math.sin((hue * Math.PI) / 180);
  const lms = [
    (l + 0.3963377774 * a + 0.2158037573 * b) ** 3,
    (l - 0.1055613458 * a - 0.0638541728 * b) ** 3,
    (l - 0.0894841775 * a - 1.291485548 * b) ** 3,
  ] as const;
  return [
    clamp(4.0767416621 * lms[0] - 3.3077115913 * lms[1] + 0.2309699292 * lms[2]),
    clamp(-1.2684380046 * lms[0] + 2.6097574011 * lms[1] - 0.3413193965 * lms[2]),
    clamp(-0.0041960863 * lms[0] - 0.7034186147 * lms[1] + 1.707614701 * lms[2]),
  ];
}

function contrast(x: Rgb, y: Rgb): number {
  const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const [hi, lo] = [luminance(x), luminance(y)].toSorted((p, q) => q - p) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const light = tokens(":root");
const themes = { light, dark: new Map([...light, ...tokens(".dark")]) };

/** Every X / X-foreground pair, plus text tokens the kit puts on several surfaces. */
function pairs(theme: Map<string, Rgb>): [text: string, surface: string][] {
  const partnered = [...theme.keys()]
    .filter((name) => name.endsWith("-foreground"))
    .map((name): [string, string] => [name, name.replace(/-foreground$/, "")])
    .filter(([, surface]) => theme.has(surface));
  const mutedText = ["background", "card", "popover", "sidebar"].map(
    (surface): [string, string] => ["muted-foreground", surface],
  );
  return [...partnered, ["foreground", "background"], ["destructive", "background"], ...mutedText];
}

describe.each(Object.entries(themes))("%s theme", (_name, theme) => {
  test.each(pairs(theme))("--%s on --%s meets AA", (text, surface) => {
    const ratio = contrast(theme.get(text)!, theme.get(surface)!);
    expect(ratio, `${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
  });
});

test("the contrast maths matches WCAG for black on white", () => {
  expect(contrast([0, 0, 0], [1, 1, 1])).toBeCloseTo(21);
});
