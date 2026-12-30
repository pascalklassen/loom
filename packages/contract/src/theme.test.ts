// A theme file as Loom reads it: every value that holds is taken, and every
// other one is named, so only it falls back.

import { expect, test } from "vitest";
import { readTheme, themeSchema } from "./theme.ts";

const sepia = {
  name: "Sepia",
  roundness: 4,
  density: "compact",
  fonts: { page: "Georgia" },
  light: { page: "#f4ecd8", text: "#3b3228" },
  dark: { page: "#1d1a16", text: "#e4dccb" },
};

test("a theme file reads as it is written", () => {
  expect(readTheme(sepia)).toEqual({ theme: sepia, faults: [] });
});

test("nothing is required", () => {
  expect(readTheme({})).toEqual({ theme: {}, faults: [] });
});

test("the schema a file names for an editor is no value of the theme", () => {
  expect(readTheme({ $schema: "./theme.schema.json", name: "Mine" })).toEqual({
    theme: { name: "Mine" },
    faults: [],
  });
});

test("a wrong value and an unknown name are left out and named; the rest holds", () => {
  const { theme, faults } = readTheme({
    ...sepia,
    density: "tight",
    colour: "red",
    light: { page: "#f4ecd8", text: "ink", code: { keyword: 5, string: "#2f5d3a" } },
    dark: "black",
  });
  expect(theme).toEqual({
    name: "Sepia",
    roundness: 4,
    fonts: { page: "Georgia" },
    light: { page: "#f4ecd8", code: { string: "#2f5d3a" } },
  });
  expect(faults.map(({ at }) => at)).toEqual([
    "density",
    "light.text",
    "light.code.keyword",
    "dark",
    "colour",
  ]);
  expect(faults[0]!.fault).toEqual({ is: "density" });
  expect(faults.at(-1)!.fault).toEqual({ is: "unknown" });
});

test.each([
  ["density", { density: "tight" }, { is: "density" }],
  ["roundness", { roundness: 40 }, { is: "pixels", least: 0, most: 24 }],
  ["fonts.size", { fonts: { size: "14px" } }, { is: "pixels", least: 12, most: 18 }],
  ["lines", { lines: 3 }, { is: "number", least: 0, most: 2 }],
  ["name", { name: 5 }, { is: "name" }],
  ["fonts.page", { fonts: { page: 5 } }, { is: "font" }],
  ["light.link", { light: { link: 5 } }, { is: "color" }],
  ["light.page", { light: { page: "red" } }, { is: "color" }],
  ["light.hover", { light: { hover: "red" } }, { is: "tint" }],
])("a wrong %s is told with what it takes", (at, file, fault) => {
  expect(readTheme(file).faults).toEqual([{ at, fault }]);
});

test("what isn't an object holds nothing", () => {
  for (const value of [null, [], "Sepia", 4]) {
    const { theme, faults } = readTheme(value);
    expect(theme).toEqual({});
    expect(faults).toEqual([{ at: "", fault: { is: "file" } }]);
  }
});

test.each([
  ["a color", "#1f66b8", true],
  ["a short one", "#fff", true],
  ["one in rgb", "rgb(55 53 47)", true],
  ["one in oklch", "oklch(0.87 0.06 266)", true],
  ["one in capitals", "#1F66B8", true],
  ["a function in capitals", "RGB(55 53 47)", false],
  ["a color by name", "red", false],
  ["a translucent page", "#1f66b880", false],
  ["a translucent page in rgb", "rgb(55 53 47 / 6%)", false],
  ["something to load", "url(https://example.com/a.png)", false],
  ["CSS after a color", "#fff; --background: red", false],
  ["a variable", "var(--link)", false],
])("the page takes no more than an opaque colour: %s", (_what, page, taken) => {
  expect(readTheme({ light: { page } }).faults).toHaveLength(taken ? 0 : 1);
});

test("a tint laid over other colours may be translucent", () => {
  const light = { hover: "rgb(55 53 47 / 6%)", code: { selection: "#1f66b830" } };
  expect(readTheme({ light })).toEqual({ theme: { light }, faults: [] });
});

test.each([
  ["a name", "Iosevka Term", true],
  ["one in another script", "源ノ明朝", true],
  ["one with an escape", "Georgia\\22", false],
  ["one over two lines", "Georgia\nserif", false],
  ["CSS", 'Georgia"; } body { display: none', false],
  ["something to load", "url(https://example.com/a.woff2)", false],
])("a font is a name and nothing else: %s", (_what, page, taken) => {
  expect(readTheme({ fonts: { page } }).faults).toHaveLength(taken ? 0 : 1);
});

test.each([
  ["roundness", 0, 24],
  ["lines", 0, 2],
  ["shadows", 0, 2],
])("%s goes from %d to %d", (name, least, most) => {
  for (const [value, wrong] of [
    [least, 0],
    [most, 0],
    [least - 1, 1],
    [most + 1, 1],
  ]) {
    expect(readTheme({ [name]: value }).faults).toHaveLength(wrong!);
  }
});

test.each([
  ["a name", "Bäckerei & Söhne 🥖", true],
  ["one over two lines", "Mine\nand yours", false],
  ["none at all", "", false],
  ["one that never ends", "a".repeat(61), false],
  ["one that turns what follows around", "Mine\u202e", false],
])("a theme's name is one short line: %s", (_what, name, taken) => {
  expect(readTheme({ name }).faults).toHaveLength(taken ? 0 : 1);
});

test("an editor's schema knows every name and value Loom takes, and no other", () => {
  const schema = themeSchema() as {
    additionalProperties: boolean;
    properties: Record<string, { properties?: Record<string, { pattern?: string }> }>;
  };
  expect(schema.additionalProperties).toBe(false);
  expect(Object.keys(schema.properties)).toEqual([
    "$schema",
    "name",
    "roundness",
    "density",
    "fonts",
    "lines",
    "shadows",
    "light",
    "dark",
  ]);
  expect(schema.properties["density"]).toMatchObject({ enum: ["compact", "normal", "roomy"] });
  const page = new RegExp(schema.properties["light"]!.properties!["page"]!.pattern!, "u");
  expect(page.test("#1F66B8")).toBe(true);
  expect(page.test("red")).toBe(false);
});
