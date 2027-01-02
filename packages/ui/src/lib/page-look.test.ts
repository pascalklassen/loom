// Whatever colour a Page is given, every word on it can be read: for each Theme Loom ships,
// on both sides, with every tint and fill.

import {
  boxFill,
  cardColours,
  cardsOn,
  plainLook,
  styleTint,
  type PageStyle,
} from "@loom/contract";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { contrastRatio, linearSrgbOf, over } from "./colour.ts";
import { readable, surfaceText, textPairs } from "./contrast.ts";
import {
  boxStyle,
  boxTokens,
  cardStyle,
  pageLook,
  pageTokens,
  solidTokens,
  standFor,
} from "./page-look.ts";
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

test.each(
  Object.entries(shippedThemes).flatMap(([name, theme]) =>
    (["light", "dark"] as const).map((side) => ({ name, theme, side })),
  ),
)("every color reads well in a box on a Page in $name, $side", ({ theme, side }) => {
  const missed: string[] = [];
  const pages: PageStyle[] = [
    {},
    { colour: { main: "#3d7ea6", tint: "strong" }, headings: looks[0]!.headings },
    { headings: { colour: "#ffe600", size: "normal", weight: "normal", mark: "band" } },
  ];
  for (const page of pages) {
    const paper = { ...theme[side].tokens, ...pageTokens(page, theme, side).tokens };
    for (const colour of [...colours, "main", "quiet"] as const) {
      for (const fill of boxFill.options) {
        for (const words of ["theme", "coloured"] as const) {
          const look = { colour, fill, edge: "side", words } as const;
          const { tokens, band, heading, card, words: said } = boxTokens(look, page, theme, side);
          const all = { ...paper, ...tokens };
          const what = JSON.stringify([page.colour, look]);
          if (ratio(heading, band) < readable) missed.push(`heading on its band: ${what}`);
          for (const background of [all["background"]!, card]) {
            if (ratio(heading, background) < readable) missed.push(`heading: ${what}`);
            const chip = over(all["chip"]!, linearSrgbOf(background));
            for (const on of [linearSrgbOf(background), chip]) {
              if (said === null || contrastRatio(linearSrgbOf(said), on) >= readable) continue;
              missed.push(`words: ${what}`);
            }
            for (const pair of textPairs(new Map(Object.entries({ ...all, background })))) {
              if (pair.ratio >= readable) continue;
              missed.push(`${pair.text} on ${pair.row ?? pair.on}, ${pair.ratio}: ${what}`);
            }
          }
        }
      }
    }
  }
  expect(missed.slice(0, 5)).toEqual([]);
});

test.each(
  Object.entries(shippedThemes).flatMap(([name, theme]) =>
    (["light", "dark"] as const).map((side) => ({ name, theme, side })),
  ),
)("words on all of a color read well in $name, $side", ({ theme, side }) => {
  for (const colour of [...colours, "main", "quiet"] as const) {
    const { fill, hover, words } = solidTokens(colour, {}, theme, side);
    for (const on of [fill, hover]) {
      expect(ratio(words, on), `${colour} on ${on}`).toBeGreaterThanOrEqual(readable);
    }
  }
});

test.each(
  Object.entries(shippedThemes).flatMap(([name, theme]) =>
    (["light", "dark"] as const).map((side) => ({ name, theme, side })),
  ),
)("cards of every color read well and can be told apart in $name, $side", ({ theme, side }) => {
  const missed: string[] = [];
  const grounds = cardColours.map((colour) => {
    const own = Object.entries(cardStyle(colour, {}, theme, side)).map(
      ([name, value]) => [name.slice(2), value] as const,
    );
    const all = { ...theme[side].tokens, ...Object.fromEntries(own) };
    for (const { text, on, row, ratio: is } of textPairs(new Map(Object.entries(all)))) {
      if (is < readable) missed.push(`${text} on ${row ?? on}, ${is}: ${colour}`);
    }
    return all["background"];
  });
  expect(missed).toEqual([]);
  expect(new Set([theme[side].tokens["background"], ...grounds]).size).toBe(cardColours.length + 1);
});

test("a box asks for the look by its name, and takes nothing from the box around it", () => {
  const warning = { name: "Warning ⚠️", colour: "#b3541e", fill: "none", edge: "side" } as const;
  const { style } = pageLook(
    { looks: [{ ...warning, words: "theme" }], callouts: { ...plainLook, colour: "quiet" } },
    loomTheme,
    "light",
  )!;
  const asked = boxStyle({ look: warning.name });
  const slot = /var\((--[^,]+)-fill, initial\)/.exec(asked["--box-fill"]!)![1];
  expect(style[`${slot}-fill` as "--"]).toBe("transparent");
  expect(style[`${slot}-side-width` as "--"]).toBe("4px");
  // Without a fill it stands on what is around it.
  expect(style[`${slot}-background` as "--"]).toBeUndefined();
  expect(asked["--background"]).toBe(`var(${slot}-background, inherit)`);
  expect(style["--callouts-fill" as "--"]).toMatch(/^#/);
  expect(boxStyle({ look: "Income" })["--box-fill"]).not.toBe(asked["--box-fill"]);
});

test("a figure has of its look what was asked for, and the rest from the card it stands in", () => {
  const each = [
    { name: "Free", colour: "main", fill: "full", edge: "none", words: "coloured" },
    { name: "Open", colour: "#b3541e", fill: "none", edge: "side", words: "coloured" },
    { name: "Paid", colour: "quiet", fill: "none", edge: "none", words: "theme" },
  ] as const;
  const { style } = pageLook(
    {
      colour: { main: "#3b5bdb", tint: "soft" },
      figures: { colour: "theme", standsOut: null, cards: true, each: [...each] },
    },
    loomTheme,
    "light",
  )!;
  const [free, open, paid] = each.map(({ name }) => {
    const slot = /var\((--[^,]+)-fill, initial\)/.exec(
      boxStyle({ figure: name })["--box-fill"]!,
    )![1];
    return (value: string) => style[`${slot}-${value}` as "--"];
  });
  expect([free!("fill"), free!("words"), free!("muted-foreground")]).toEqual([
    // As it was picked.
    "#3b5bdb",
    "#ffffff",
    "#ffffff",
  ]);
  expect([free!("edge-color"), free!("edge-width")]).toEqual(["transparent", undefined]);
  expect([open!("fill"), open!("edge-width"), open!("side-width")]).toEqual([
    undefined,
    undefined,
    "4px",
  ]);
  expect(open!("words")).toMatch(/^#/);
  expect([paid!("fill"), paid!("edge-color"), paid!("edge-width")]).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
});

const linkOf = (main: string, side: "light" | "dark") =>
  pageTokens({ colour: { main, tint: "none" } }, loomTheme, side).tokens["link"];

test("a color stays as it was picked where it reads well, and keeps its hue where it doesn't", () => {
  expect(linkOf("#1c4f73", "light")).toBe("#1c4f73");
  const [red, green, blue] = linearSrgbOf(linkOf("#ffe600", "light")!);
  expect(red).toBeGreaterThan(green * 0.9);
  expect(green).toBeGreaterThan(blue * 5);
});

test("a button the person put on a Page has the Page's color", () => {
  const { tokens } = pageTokens({ colour: { main: "#b3541e", tint: "none" } }, loomTheme, "light");
  const [red, , blue] = linearSrgbOf(tokens["primary-pale"]!);
  expect(red).toBeGreaterThan(blue);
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
