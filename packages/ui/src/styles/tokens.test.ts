// Every text-on-surface pair meets WCAG AA (4.5:1) in both themes, read from
// tokens.css itself so the check can't drift from the values. The syntax
// palette is held to the same bar and to the tokens it mirrors.

import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  contrastRatio,
  type LinearRgb,
  linearSrgbOf,
  over,
  parseColour,
  toHex,
} from "../lib/colour.ts";
import { mirroredTokens, syntaxPalettes, textRoles } from "../lib/syntax-palette.ts";

const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8");

/** The declarations inside the block opened by `selector {`, as written. */
function declarations(selector: string): [name: string, value: string][] {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no ${selector} block in tokens.css`);
  const block = css.slice(start, css.indexOf("\n}", start)).replaceAll(/\/\*[\s\S]*?\*\//g, "");
  return [...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name!, value!]);
}

/** A side's colours: a token that only names another (`var(--other)`) takes that one's value. */
function coloursOf(...selectors: string[]): Map<string, string> {
  const written = new Map(selectors.flatMap(declarations));
  const valueOf = (value: string): string => {
    const alias = /^var\(--([\w-]+)\)$/.exec(value);
    return alias ? valueOf(written.get(alias[1]!)!) : value;
  };
  return new Map(
    [...written]
      .map(([name, value]): [string, string] => [name, valueOf(value)])
      .filter(([, value]) => /^(#|rgb\(|oklch\()/.test(value)),
  );
}

const values = { light: coloursOf(":root"), dark: coloursOf(":root", ".dark") };

/** Surfaces text is set on directly, besides each surface's own `-foreground`. */
const textSurfaces = ["background", "card", "popover", "sidebar", "chrome", "tab-strip"];

/** Surfaces that hold rows, which the pointer or a choice fills with a translucent tone. */
const rowSurfaces = ["background", "popover", "sidebar", "chrome", "tab-strip"];

/**
 * Text tokens the kit and the workbench put on every surface: body and strong
 * text, captions, links, the git status colours (modified, added, and removed
 * or conflicted, which is `destructive`), healthy (`ok`), and the three
 * statuses as marks.
 */
const surfaceText = [
  "foreground",
  "strong",
  "muted-foreground",
  "link",
  "destructive",
  "modified",
  "added",
  "ok",
  "needs-you-foreground",
  "working-foreground",
  "ready-foreground",
];

interface Pair {
  text: string;
  on: string;
  ratio: number;
}

/** Every X / X-foreground pair, plus text tokens the kit puts on several surfaces. */
function textPairs(theme: Map<string, string>): Pair[] {
  const colour = (name: string) => linearSrgbOf(theme.get(name)!);
  const pair = (text: string, surface: string): Pair => ({
    text: `--${text}`,
    on: `--${surface}`,
    ratio: contrastRatio(colour(text), colour(surface)),
  });
  const onRow = (text: string, row: string, surface: string): Pair => ({
    text: `--${text}`,
    on: `--${row} over --${surface}`,
    ratio: contrastRatio(colour(text), over(theme.get(row)!, colour(surface))),
  });
  const names = [...theme.keys()];
  const partnered = names
    .filter((name) => name.endsWith("-foreground"))
    .map((name): [string, string] => [name, name.replace(/-foreground$/, "")])
    .filter(([, surface]) => theme.has(surface) && parseColour(theme.get(surface)!).alpha === 1)
    .map(([text, surface]) => pair(text, surface));
  const onSurfaces = surfaceText.flatMap((text) =>
    textSurfaces.map((surface) => pair(text, surface)),
  );
  // A chosen row's captions step up to the body text (the `chosen-row` utility):
  // secondary text would miss AA on its fill.
  const onRows = rowSurfaces.flatMap((surface) => [
    ...surfaceText.map((text) => onRow(text, "accent", surface)),
    onRow("foreground", "chip", surface),
    ...surfaceText
      .filter((text) => text !== "muted-foreground")
      .map((text) => onRow(text, "chosen", surface)),
  ]);
  // A Project's initial on its mark's swatch.
  const marks = names
    .filter((name) => /^project-\d$/.test(name))
    .map((swatch) => pair("strong", swatch));
  // A diff's line numbers.
  const numbers = ["added-line", "removed-line"].map((fill) => pair("muted-foreground", fill));
  return [...partnered, ...onSurfaces, ...onRows, ...marks, ...numbers];
}

describe.each(Object.entries(values))("%s theme", (name, theme) => {
  const palette = syntaxPalettes[name as "light" | "dark"];

  test.each(textPairs(theme))("$text on $on meets AA", ({ ratio }) => {
    expect(ratio, `${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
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

  test.each(Object.entries(mirroredTokens))("syntax %s mirrors --%s", (key, token) => {
    expect(palette[key as keyof typeof mirroredTokens]).toBe(theme.get(token));
  });

  // 5.5:1, not AA's 4.5: the headroom is what keeps code at AA on a diff's fills.
  test.each(textRoles)("syntax %s is at least 5.5:1 on the background", (role) => {
    const ratio = contrastRatio(linearSrgbOf(palette[role]), linearSrgbOf(palette.background));
    expect(ratio, `${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(5.5);
  });

  // Diffs draw code on a changed line's fill, and a changed word's fill over
  // that (Monaco, and @pierre/diffs through chats/edit-diff.tsx). A code block
  // is set in the sidebar's tone.
  const codeSurfaces: [surface: string, colour: LinearRgb][] = [
    ["a code block", linearSrgbOf(theme.get("sidebar")!)],
    ...(["inserted", "deleted"] as const).flatMap((kind): [string, LinearRgb][] => {
      const line = linearSrgbOf(palette[`${kind}Line`]);
      return [
        [`an ${kind} line`, line],
        [`an ${kind} word`, over(palette[`${kind}Text`], line)],
      ];
    }),
  ];
  const code = textRoles.flatMap((role) =>
    codeSurfaces.map(([surface, colour]) => ({ role, surface, colour })),
  );
  test.each(code)("syntax $role meets AA on $surface", ({ role, colour }) => {
    const ratio = contrastRatio(linearSrgbOf(palette[role]), colour);
    expect(ratio, `${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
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
  expect(() => toHex("var(--link)")).toThrow("Not a colour Loom reads");
});
