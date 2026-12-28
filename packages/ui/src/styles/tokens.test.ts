// Every text-on-surface pair meets WCAG AA (4.5:1) on both sides of every theme
// Loom ships and of one as strong as a file can be, code's colours too; and tokens.css, which stands while no theme
// is laid over it, holds Loom's own.

import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { contrastRatio, linearSrgbOf, over, toHex } from "../lib/colour.ts";
import {
  codePairs,
  hardToRead,
  readable,
  rowSurfaces,
  surfaceText,
  textPairs,
  textSurfaces,
} from "../lib/contrast.ts";
import { loomTheme, resolveTheme, shippedThemes, type Side, textRoles } from "../lib/theme.ts";

const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8");

/** The declarations inside the block opened by `selector {`, as written. */
function declarations(selector: string): [name: string, value: string][] {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no ${selector} block in tokens.css`);
  const block = css.slice(start, css.indexOf("\n}", start)).replaceAll(/\/\*[\s\S]*?\*\//g, "");
  return [...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name!, value!]);
}

const written = {
  light: new Map(declarations(":root")),
  dark: new Map([":root", ".dark"].flatMap(declarations)),
};

/** What tokens.css comes to on a side with a theme's tokens over it, a token that only names another (`var(--other)`) by that one's value. */
function valuesOf(side: Side, tokens: Record<string, string>): Map<string, string> {
  const all = new Map([...written[side], ...Object.entries(tokens)]);
  const valueOf = (value: string): string => {
    const alias = /^var\(--([\w-]+)\)$/.exec(value);
    return alias ? valueOf(all.get(alias[1]!)!) : value;
  };
  return new Map([...all].map(([name, value]) => [name, valueOf(value)]));
}

/** Black on white and white on black, square, with lines as strong as text and no shadows. */
const strong = resolveTheme({
  name: "Strong",
  roundness: 0,
  shadows: 0,
  light: {
    page: "#ffffff",
    text: "#000000",
    sidebar: "#f2f2f2",
    fill: "#e4e4e4",
    chosen: "rgb(0 0 0 / 14%)",
    line: "#000000",
    outline: "#000000",
    link: "#0b45b5",
    error: "#a81c12",
  },
  dark: {
    page: "#000000",
    text: "#ffffff",
    sidebar: "#101010",
    floating: "#000000",
    fill: "#262626",
    hover: "rgb(255 255 255 / 12%)",
    chosen: "rgb(255 255 255 / 19%)",
    chip: "rgb(255 255 255 / 12%)",
    line: "#ffffff",
    outline: "#ffffff",
  },
});

const sidesOfThemes = [...Object.values(shippedThemes), strong].flatMap((theme) =>
  (["light", "dark"] as const).map((side) => ({ theme, name: theme.name, side, ...theme[side] })),
);

test.each(["light", "dark"] as const)("tokens.css holds Loom's own %s side", (side) => {
  const values = valuesOf(side, {});
  const inCss = Object.keys(loomTheme[side].tokens).map((name) => [name, values.get(name)]);
  expect(Object.fromEntries(inCss)).toEqual(loomTheme[side].tokens);
});

test("QR codes stay black on white in every theme", () => {
  for (const { side, tokens } of sidesOfThemes) {
    const values = valuesOf(side, tokens);
    expect(values.get("qr")).toBe("#ffffff");
    expect(values.get("qr-foreground")).toBe("#000000");
  }
});

describe.each(sidesOfThemes)("$name, $side", ({ theme: whole, side, tokens, code: palette }) => {
  const theme = valuesOf(side, tokens);

  // textPairs leaves out a pair with a name it doesn't find.
  test("every text and surface has its token", () => {
    expect([...surfaceText, ...textSurfaces, ...rowSurfaces].filter((n) => !theme.has(n))).toEqual(
      [],
    );
  });

  const pairs = textPairs(theme).map(({ text, on, row, ratio }) => ({
    text,
    on: row ? `--${row} over --${on}` : `--${on}`,
    ratio,
  }));
  test.each(pairs)("--$text on $on meets AA", ({ ratio }) => {
    expect(ratio, `${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(readable);
  });

  // An edit that waits for the person: its line counts stand on the open card.
  test.each(["added", "destructive"])("--%s on --needs-you meets AA", (text) => {
    const ratio = contrastRatio(
      linearSrgbOf(theme.get(text)!),
      linearSrgbOf(theme.get("needs-you")!),
    );
    expect(ratio, `${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(readable);
  });

  // 2:1, not the 3:1 WCAG asks of a mark that stands alone: a changed line also
  // has its fill, and its sign or its side of the diff.
  const edges = ["added", "removed"].flatMap((kind) =>
    [`${kind}-line`, "background"].map((under) => [`${kind}-edge`, under] as const),
  );
  test.each(edges)("--%s stands out from --%s", (edge, under) => {
    const ratio = contrastRatio(linearSrgbOf(theme.get(edge)!), linearSrgbOf(theme.get(under)!));
    expect(ratio, `${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(2);
  });

  // As much as `muted` does from the page, where the fills look the same.
  test.each(rowSurfaces)("a chip stands out from --%s", (surface) => {
    const under = linearSrgbOf(theme.get(surface)!);
    const ratio = contrastRatio(over(theme.get("chip")!, under), under);
    expect(ratio, `${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(1.12);
  });

  // Loom's own is at 1.11 in light: this holds the others near it.
  test.each(rowSurfaces)("a row under the pointer stands out from --%s", (surface) => {
    const under = linearSrgbOf(theme.get(surface)!);
    const ratio = contrastRatio(over(theme.get("accent")!, under), under);
    expect(ratio, `${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(1.1);
  });

  // 5.5:1, not AA's 4.5: the headroom is what keeps code at AA on a diff's fills.
  test.each(textRoles)("syntax %s is at least 5.5:1 on the background", (role) => {
    const ratio = contrastRatio(linearSrgbOf(palette[role]), linearSrgbOf(palette.background));
    expect(ratio, `${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(5.5);
  });

  test.each(codePairs(theme.get("sidebar")!, palette))(
    "syntax $role meets AA on $on",
    ({ ratio }) => {
      expect(ratio, `${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(readable);
    },
  );

  test("Settings would have nothing to say about it", () => {
    expect(hardToRead(whole, side)).toEqual([]);
  });
});

test("the contrast maths matches WCAG for black on white", () => {
  expect(contrastRatio([0, 0, 0], [1, 1, 1])).toBeCloseTo(21);
});

test("a colour reads the same however it is written", () => {
  expect(toHex("oklch(1 0 0)")).toBe("#ffffff");
  expect(toHex("oklch(0 0 0 / 50%)")).toBe("#00000080");
  expect(toHex("rgb(55 53 47)")).toBe("#37352f");
  expect(toHex("rgb(255 255 255 / 0.2)")).toBe("#ffffff33");
  expect(toHex("#1f66b8")).toBe("#1f66b8");
  expect(toHex("#1f66b826")).toBe("#1f66b826");
  expect(toHex("#16b")).toBe("#1166bb");
  expect(() => toHex("var(--link)")).toThrow("Not a colour Loom reads");
});
