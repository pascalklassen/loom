// What a theme's file comes to: a table of values in and tokens out. The shares
// are those of "What a theme file holds" (issue 16).

import { readTheme, type ThemeFile } from "@loom/contract";
import { describe, expect, test } from "vitest";
import { contrastRatio, linearSrgbOf, linearToHex } from "./colour.ts";
import { hardToRead } from "./contrast.ts";
import { newThemeFrom } from "./new-theme.ts";
import { loomTheme, resolveTheme, shippedThemes, themeCss } from "./theme.ts";

const light = (file: ThemeFile) => resolveTheme(file).light.tokens;
const dark = (file: ThemeFile) => resolveTheme(file).dark.tokens;

/** The CSS of a file as it lies on the disk. */
const css = (file: unknown) => themeCss(resolveTheme(readTheme(file).theme));
/** What Settings says is hard to read, a line each. */
const words = (file: ThemeFile, side: "light" | "dark" = "light") =>
  hardToRead(resolveTheme(file), side).map(({ what, ratio }) => `${what}: ${ratio}`);

/** A colour's channels, 0 to 255. */
const bytes = (colour: string) =>
  linearToHex(linearSrgbOf(colour))
    .slice(1)
    .match(/../g)!
    .map((channel) => Number.parseInt(channel, 16));

describe("the neutral colours are mixed from page and text", () => {
  // Greys, so each share can be read off: 240 and 64 lie 176 apart, 20 and 220 lie 200.
  const greys: ThemeFile = {
    light: { page: "#f0f0f0", text: "#404040" },
    dark: { page: "#141414", text: "#dcdcdc" },
  };
  test.each([
    ["the page", "background", "#f0f0f0", "#141414"],
    ["text", "foreground", "#404040", "#dcdcdc"],
    ["sidebar, code blocks: 3%, 4%", "sidebar", "#ebebeb", "#1c1c1c"],
    ["floating: 0%, 6%", "popover", "#f0f0f0", "#202020"],
    ["fill: 8%, 7%", "muted", "#e2e2e2", "#222222"],
    ["lines: 10%, 11%", "border", "#dedede", "#2a2a2a"],
    ["field outline: 35%, 42%", "input", "#b2b2b2", "#686868"],
    ["secondary text: 75%, 71%", "muted-foreground", "#6c6c6c", "#a2a2a2"],
    ["strong text: 112%, 113%", "strong", "#2b2b2b", "#f6f6f6"],
    ["hover: 6% over any surface", "accent", "rgb(64 64 64 / 6%)", "rgb(220 220 220 / 6%)"],
    ["the chosen row: 9%, 11%", "chosen", "rgb(64 64 64 / 9%)", "rgb(220 220 220 / 11%)"],
    ["a chip: 7%", "chip", "rgb(64 64 64 / 7%)", "rgb(220 220 220 / 7%)"],
  ])("%s", (_what, token, onLight, onDark) => {
    expect(light(greys)[token]).toBe(onLight);
    expect(dark(greys)[token]).toBe(onDark);
  });

  test("channel by channel", () => {
    const sepia = light({ light: { page: "#f4ecd8", text: "#3b3228" } });
    expect(sepia).toMatchObject({ sidebar: "#eee6d3", muted: "#e5ddca" });
  });

  test("strong text stops at black and white", () => {
    const contrast: ThemeFile = {
      light: { page: "#ffffff", text: "#000000" },
      dark: { page: "#000000", text: "#ffffff" },
    };
    expect(light(contrast)["strong"]).toBe("#000000");
    expect(dark(contrast)["strong"]).toBe("#ffffff");
  });

  test("one the file sets itself stays as written", () => {
    const tokens = light({ light: { ...greys.light, sidebar: "oklch(0.9 0.02 80)" } });
    expect(tokens).toMatchObject({ sidebar: "oklch(0.9 0.02 80)", muted: "#e2e2e2" });
  });

  // "On the look from issue 15, each mix lands within 4 of 255 per channel of the colour picked there."
  test.each(["light", "dark"] as const)("on Loom's own %s page it lands on Loom's look", (side) => {
    const { background: page, foreground: text, ...picked } = loomTheme[side].tokens;
    const mixed = resolveTheme({ [side]: { page, text } })[side].tokens;
    const tokens = ["sidebar", "popover", "muted", "border", "input", "muted-foreground", "strong"];
    const off = tokens.filter((token) =>
      bytes(mixed[token]!).some(
        (channel, index) => Math.abs(channel - bytes(picked[token]!)[index]!) > 4,
      ),
    );
    expect(off).toEqual([]);
  });
});

describe("what a file leaves out", () => {
  test("an empty one is Loom", () => {
    const { light: lightSide, dark: darkSide } = resolveTheme({});
    expect(lightSide).toEqual(loomTheme.light);
    expect(darkSide).toEqual(loomTheme.dark);
  });

  test("a side it lacks takes Loom's colours and keeps its roundness", () => {
    const theme = resolveTheme({ roundness: 2, light: { page: "#f4ecd8" } });
    expect(theme.dark.tokens).toEqual({ ...loomTheme.dark.tokens, radius: "0.125rem" });
  });

  test("links, statuses, diffs, code and Project marks are Loom's unless set", () => {
    const { tokens, code } = resolveTheme({
      dark: { page: "#1d1a16", link: "#e0b060", code: { keyword: "#ff8800" } },
    }).dark;
    expect(tokens["link"]).toBe("#e0b060");
    for (const token of [
      "destructive",
      "needs-you",
      "ready-foreground",
      "added-line",
      "project-3",
    ]) {
      expect(tokens[token]).toBe(loomTheme.dark.tokens[token]);
    }
    expect(code).toMatchObject({ keyword: "#ff8800", string: loomTheme.dark.code.string });
  });
});

describe("the main button", () => {
  test("has the theme's own colour, else its link's, else Loom's", () => {
    expect(light({ light: { button: "#1f883d", link: "#aa0000" } })["primary"]).toBe("#1f883d");
    expect(light({ light: { page: "#f4ecd8", link: "#aa0000" } })["primary"]).toBe("#aa0000");
    expect(light({ light: { page: "#f4ecd8" } })["primary"]).toBe(
      loomTheme.light.tokens["primary"],
    );
  });

  test.each([
    ["white where that reads well", "#1f883d", "#ffffff", "#1b7836"],
    ["black on a light one", "#7db4ee", "#000000", "#8dbdf0"],
  ])(
    "what is on it is %s, and it moves away from that under the pointer",
    (_, button, on, hover) => {
      expect(dark({ dark: { button } })).toMatchObject({
        "primary-foreground": on,
        "primary-hover": hover,
      });
    },
  );

  test("a pale one has its hue, and words that read well on it", () => {
    for (const button of ["#1f883d", "#ffe600", "#101010", "#808080"]) {
      for (const tokens of [light({ light: { button } }), dark({ dark: { button } })]) {
        const text = linearSrgbOf(tokens["primary-pale-foreground"]!);
        for (const fill of ["primary-pale", "primary-pale-hover"]) {
          expect(contrastRatio(text, linearSrgbOf(tokens[fill]!))).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
    const [red, green, blue] = linearSrgbOf(
      light({ light: { button: "#1f883d" } })["primary-pale"]!,
    );
    expect(green).toBeGreaterThan(Math.max(red, blue));
  });

  test("a new theme keeps the one of the theme it starts from", () => {
    expect(newThemeFrom(shippedThemes["github"]!)).toMatchObject({
      light: { button: "#1f883d" },
      dark: { button: "#347d39" },
    });
  });
});

describe("one control each", () => {
  test.each([
    [0, "0rem"],
    [4, "0.25rem"],
    [8, "0.5rem"],
  ])("roundness %d is a corner of %s", (roundness, radius) => {
    expect(light({ roundness })["radius"]).toBe(radius);
  });

  test.each([
    ["compact", "1.625rem", "2rem", "1.75rem"],
    ["normal", "1.875rem", "2.375rem", "2rem"],
    ["roomy", "2.25rem", "2.75rem", "2rem"],
  ] as const)(
    "%s rows are %s in a side area and %s in a list, a button %s",
    (density, row, listRow, control) => {
      expect(light({ density })).toMatchObject({
        "row-height": row,
        "list-row-height": listRow,
        "control-height": control,
      });
    },
  );

  test("a font comes before Loom's own; the ones Loom brings go by their plain name", () => {
    const loom = light({})["interface-font"]!;
    const tokens = light({ fonts: { interface: "Verdana", page: "Literata", size: 15.4 } });
    expect(tokens["interface-font"]).toBe(`"Verdana", ${loom}`);
    expect(tokens["page-font"]).toBe(`"Literata Variable", ${loom}`);
    expect(tokens["code-font"]).toBe(loomTheme.light.tokens["code-font"]);
    expect(tokens["text-scale"]).toBe("1.1");
  });

  test("Pages are in the interface's font unless told", () => {
    const tokens = light({ fonts: { interface: "Verdana" } });
    expect(tokens["page-font"]).toBe(tokens["interface-font"]);
  });

  const greys = { page: "#f0f0f0", text: "#404040" };
  test.each([
    [0, "transparent"],
    [0.5, "#e7e7e7"],
    [1, "#dedede"],
    [2, "#cccccc"],
  ])("lines at %d", (lines, border) => {
    const tokens = light({ lines, light: greys });
    expect(tokens["border"]).toBe(border);
    // A field can always be found.
    expect(tokens["input"]).toBe("#b2b2b2");
    // What floats has a line around it.
    expect(tokens["shadow-of-card"]).toBe(`0 0 0 1px ${border}, 0 2px 6px rgb(15 15 15 / 5%)`);
  });

  test("the guides in code stay soft, however strong the theme's lines are", () => {
    const strong = resolveTheme({ lines: 2, light: { ...greys, line: "#000000" } }).light.code;
    expect(strong).toMatchObject({ border: "#000000", guide: "#dedede" });
    expect(loomTheme.dark.code.guide).toBe(loomTheme.dark.code.border);
  });

  test.each([
    [0, "0 0 0 1px rgb(15 15 15 / 6%)"],
    [1, "0 0 0 1px rgb(15 15 15 / 6%), 0 8px 28px rgb(15 15 15 / 14%)"],
    [2, "0 0 0 1px rgb(15 15 15 / 6%), 0 8px 28px rgb(15 15 15 / 28%)"],
  ])("shadows at %d", (shadows, float) => {
    expect(light({ shadows })["shadow-of-float"]).toBe(float);
  });
});

describe("a theme's CSS", () => {
  test("Loom's own needs none: tokens.css has its values", () => {
    expect(themeCss(loomTheme)).toBe("");
  });

  test("what differs on one side is written for both, as one lies over the other", () => {
    expect(themeCss(resolveTheme({ light: { error: "#aa0000" } }))).toBe(
      `html:root{--destructive:#aa0000;}html:root.dark{--destructive:${loomTheme.dark.tokens["destructive"]};}`,
    );
  });
});

describe("nothing in a file reaches the CSS as more than a value", () => {
  test.each([
    "url(https://example.com/a.png)",
    'url("data:image/svg+xml,x")',
    "red; background: blue",
    "#fff}body{display:none",
    "#fff/**/",
    "var(--link)",
    "#fff\n--link: red",
    '"; } @import "https://example.com/a.css',
    "\\22 ; }",
    "image-set('a.png' 1x)",
  ])("%s", (value) => {
    const fonts = { interface: value, page: value, code: value, size: value };
    const colours = Object.fromEntries(
      ["page", "text", "link", "hover", "line", "project1"].map((name) => [name, value]),
    );
    const side = { ...colours, code: { keyword: value, selection: value } };
    const controls = { roundness: value, density: value, lines: value, shadows: value };
    expect(css({ name: value, ...controls, fonts, light: side, dark: side })).toBe("");
  });

  // Words that mean something to CSS or to JavaScript, but are names like any other.
  test.each(["inherit", "constructor", "toString"])("a font called %s", (name) => {
    expect(light({ fonts: { code: name } })["code-font"]).toBe(
      `"${name}", ${loomTheme.light.tokens["code-font"]}`,
    );
  });
});

describe("a new theme's file", () => {
  test("has the current one's page and text, fonts, roundness and density, and no more", () => {
    const essays = resolveTheme({
      name: "Essays",
      roundness: 6,
      density: "roomy",
      fonts: { page: "Literata", size: 14.5 },
      shadows: 0.7,
      light: { page: "#ffffff", text: "#37352f", sidebar: "#f7f7f5", link: "#2a6a94" },
      dark: { page: "#191919", text: "#d4d4d4", error: "#ec918c" },
    });
    expect(newThemeFrom(essays)).toEqual({
      roundness: 6,
      density: "roomy",
      fonts: { interface: "Inter", page: "Literata", code: "JetBrains Mono", size: 14.5 },
      light: { page: "#ffffff", text: "#37352f" },
      dark: { page: "#191919", text: "#d4d4d4" },
    });
  });

  test("has a text colour too where the one it would get is hard to read, moved towards the text", () => {
    // Secondary text mixed on #282c34 comes to 4.0:1; Loom's links and errors read well there.
    const { dark: side } = newThemeFrom(
      resolveTheme({ dark: { page: "#282c34", text: "#abb2bf" } }),
    );
    expect(Object.keys(side)).toEqual(["page", "text", "secondary"]);
    const [mixed, moved, text] = [
      dark({ dark: { page: "#282c34", text: "#abb2bf" } })["muted-foreground"]!,
      side.secondary!,
      "#abb2bf",
    ].map((colour) => bytes(colour)[0]!);
    expect(moved).toBeGreaterThan(mixed!);
    expect(moved).toBeLessThan(text!);
  });

  test("keeps the person's colours where the text itself is hard to read", () => {
    const faint = { page: "#ffffff", text: "#aaaaaa" };
    expect(newThemeFrom(resolveTheme({ light: faint })).light).toEqual(faint);
  });

  test.each(Object.keys(shippedThemes))("starts with nothing hard to read, from %s", (id) => {
    const file = newThemeFrom(shippedThemes[id]!);
    expect({ light: words(file), dark: words(file, "dark") }).toEqual({ light: [], dark: [] });
  });
});

describe("what is hard to read", () => {
  test("a pair is named in words, with its ratio", () => {
    // #8c8c8c has a luminance of 0.262: 1.05 / 0.312 on white.
    expect(words({ light: { secondary: "#8c8c8c" } })).toEqual([
      "Secondary text on a fill: 2.9",
      "Secondary text on the page: 3.3",
      "Secondary text on menus and dialogs: 3.3",
      "Secondary text on the sidebar: 3.1",
      "Secondary text on an added line: 3.0",
      "Secondary text on a removed line: 3.0",
    ]);
    expect(words({ light: { secondary: "#8c8c8c" } }, "dark")).toEqual([]);
  });

  test("one that passes on the page but not on a row there is named for the row", () => {
    // #767676 on white is WCAG's own 4.54.
    expect(words({ light: { link: "#767676", sidebar: "#ffffff", fill: "#ffffff" } })).toContain(
      "Links on a row under the pointer: 4.0",
    );
  });

  test("a colour of code is named for each surface it misses on", () => {
    expect(words({ dark: { code: { comment: "#777777" } } }, "dark")).toContain(
      "Comments in code on the page: 3.9",
    );
  });
});
