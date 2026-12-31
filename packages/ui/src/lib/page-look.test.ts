// Whatever colour a Page is given, every word on it can be read: for each Theme Loom ships,
// on both sides, with every tint and fill.

import { cardsOn, styleTint, type PageStyle } from "@loom/contract";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { contrastRatio, linearSrgbOf } from "./colour.ts";
import { readable, surfaceText, textPairs } from "./contrast.ts";
import { pageLook, pageTokens, standFor } from "./page-look.ts";
import { loomTheme, shippedThemes } from "./theme.ts";

const byte = (value: number) => value.toString(16).padStart(2, "0");
/** Every corner of what can be picked, and what lies between. */
const steps = [0, 85, 170, 255];
const colours = steps.flatMap((r) =>
  steps.flatMap((g) => steps.map((b) => `#${byte(r)}${byte(g)}${byte(b)}`)),
);

const looks = colours.flatMap((main): PageStyle[] =>
  styleTint.options.flatMap((tint) =>
    (["plain", "tinted"] as const).map((fill) => ({
      colour: { main, tint },
      headings: { colour: "main", size: "normal", weight: "normal", mark: "band" },
      cards: { on: cardsOn.options, fill, edge: "thin", corners: 12, spacing: "normal" },
    })),
  ),
);

const ratio = (text: string, on: string) => contrastRatio(linearSrgbOf(text), linearSrgbOf(on));

test.each(
  Object.entries(shippedThemes).flatMap(([name, theme]) =>
    (["light", "dark"] as const).map((side) => ({ name, theme, side })),
  ),
)("every color reads well on a Page in $name, $side", ({ theme, side }) => {
  const missed: string[] = [];
  for (const look of looks) {
    const { tokens, card, band, heading } = pageTokens(look, theme, side);
    const all = { ...theme[side].tokens, ...tokens };
    const what = JSON.stringify(look);
    if (ratio(heading, band) < readable) missed.push(`heading on its band: ${what}`);
    // In a card the page's own color is the card's.
    for (const background of [all["background"]!, card]) {
      if (ratio(heading, background) < readable) missed.push(`heading: ${what}`);
      const pairs = textPairs(new Map(Object.entries({ ...all, background })));
      for (const { text, on, row, ratio: is } of pairs) {
        if (is < readable) missed.push(`${text} on ${row ?? on}, ${is}: ${what}`);
      }
    }
  }
  expect(missed.slice(0, 5)).toEqual([]);
});

const linkOf = (main: string, side: "light" | "dark") =>
  pageTokens({ colour: { main, tint: "none" } }, loomTheme, side).tokens["link"];

test("a color stays as it was picked where it reads well, and keeps its hue where it doesn't", () => {
  expect(linkOf("#1c4f73", "light")).toBe("#1c4f73");
  const [red, green, blue] = linearSrgbOf(linkOf("#ffe600", "light")!);
  expect(red).toBeGreaterThan(green * 0.9);
  expect(green).toBeGreaterThan(blue * 5);
});

const pageIn = (tint: "none" | "soft" | "strong") =>
  pageTokens({ colour: { main: "#3d7ea6", tint } }, loomTheme, "light").tokens["background"];

test("a tint shows, and only as far as it was asked for", () => {
  expect(pageIn("none")).toBeUndefined();
  expect(pageIn("soft")).toBe("#f3f7fa");
  expect(pageIn("strong")).toBe("#e8f0f4");
});

test("what stands for another token follows it in a Page too", () => {
  const css = readFileSync(new URL("../styles/tokens.css", import.meta.url), "utf8");
  const root = css.slice(css.indexOf(":root {"), css.indexOf("}", css.indexOf(":root {")));
  const said = [...root.matchAll(/--([\w-]+): var\(--([\w-]+)\);/g)].map(([, name, of]) => [
    name,
    of,
  ]);
  const known = new Set([...surfaceText, "muted"]);
  expect(Object.fromEntries(said.filter(([, of]) => known.has(of!)))).toEqual(standFor);
});

test("a Page without a look of its own, or with only a cover, is the Theme's", () => {
  expect(pageLook({}, loomTheme, "light")).toBeUndefined();
  const headings = { colour: "theme", size: "small", weight: "heavy", mark: "line" } as const;
  expect(pageLook({ headings }, loomTheme, "light")).toEqual({
    style: {
      "--heading-color": loomTheme.light.tokens["strong"],
      "--heading-band": expect.any(String),
      "--heading-size": "0.85",
      "--heading-weight": "800",
    },
    "data-look": "",
    "data-heading-mark": "line",
  });
});
