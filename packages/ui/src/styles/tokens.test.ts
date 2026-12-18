// Every text-on-surface pair meets WCAG AA (4.5:1) in both themes, read from
// tokens.css itself so the check can't drift from the values. The syntax
// palette is held to the same bar and to the tokens it mirrors.

import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  contrastRatio,
  type LinearRgb,
  linearSrgbOf,
  oklchToHex,
  over,
  parseOklch,
} from "../lib/oklch.ts";
import { mirroredTokens, syntaxPalettes, textRoles } from "../lib/syntax-palette.ts";

const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8");

/** `--name: oklch(...)` declarations inside the block opened by `selector {`, as written. */
function tokenValues(selector: string): Map<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no ${selector} block in tokens.css`);
  const block = css.slice(start, css.indexOf("}", start));
  return new Map(
    [...block.matchAll(/--([\w-]+):\s*(oklch\([^)]+\))/g)].map(([, name, value]) => [
      name!,
      value!,
    ]),
  );
}

const lightValues = tokenValues(":root");
const values = { light: lightValues, dark: new Map([...lightValues, ...tokenValues(".dark")]) };

/** Opaque tokens only: translucent ones (borders, inputs) are never a text pair. */
function opaque(theme: Map<string, string>): Map<string, LinearRgb> {
  return new Map(
    [...theme]
      .filter(([, value]) => parseOklch(value).alpha === undefined)
      .map(([name, value]) => [name, linearSrgbOf(value)]),
  );
}

/** Surfaces text is set on directly, besides each surface's own `-foreground`. */
const textSurfaces = ["background", "card", "popover", "sidebar", "chrome", "tab-strip"];

/**
 * Text tokens the kit and the workbench put on every surface: body and strong
 * text, captions, the git status colours (modified, added, and removed or
 * conflicted, which is `destructive`), and healthy (`ok`).
 */
const surfaceText = [
  "foreground",
  "strong",
  "muted-foreground",
  "destructive",
  "modified",
  "added",
  "ok",
];

/** Every X / X-foreground pair, plus text tokens the kit puts on several surfaces. */
function pairs(theme: Map<string, LinearRgb>): [text: string, surface: string][] {
  const partnered = [...theme.keys()]
    .filter((name) => name.endsWith("-foreground"))
    .map((name): [string, string] => [name, name.replace(/-foreground$/, "")])
    .filter(([, surface]) => theme.has(surface));
  const onSurfaces = surfaceText.flatMap((text) =>
    textSurfaces.map((surface): [string, string] => [text, surface]),
  );
  // Links (and the mark) may sit anywhere: in content, the side areas and the chrome.
  const links = textSurfaces.map((surface): [string, string] => ["link", surface]);
  // Captions in a hovered or selected row, in the content and in the side areas.
  const onRows: [string, string][] = [
    ["muted-foreground", "accent"],
    ["muted-foreground", "sidebar-accent"],
  ];
  // A Project's initial on its mark's swatch.
  const marks = [...theme.keys()]
    .filter((name) => /^project-\d$/.test(name))
    .map((swatch): [string, string] => ["strong", swatch]);
  return [...partnered, ...onSurfaces, ...links, ...onRows, ...marks];
}

describe.each(Object.entries(values))("%s theme", (name, theme) => {
  const colours = opaque(theme);
  const palette = syntaxPalettes[name as "light" | "dark"];

  test.each(pairs(colours))("--%s on --%s meets AA", (text, surface) => {
    const ratio = contrastRatio(colours.get(text)!, colours.get(surface)!);
    expect(ratio, `${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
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
  // that (Monaco, and @pierre/diffs through chats/edit-diff.tsx).
  const diffFills = (["inserted", "deleted"] as const).flatMap(
    (kind): [fill: string, colour: LinearRgb][] => {
      const line = over(palette[`${kind}Line`], linearSrgbOf(palette.background));
      return [
        [`a ${kind} line`, line],
        [`an ${kind} word`, over(palette[`${kind}Text`], line)],
      ];
    },
  );
  const onFills = textRoles.flatMap((role) =>
    diffFills.map(([fill, colour]): [(typeof textRoles)[number], string, LinearRgb] => [
      role,
      fill,
      colour,
    ]),
  );
  test.each(onFills)("syntax %s meets AA on %s", (role, _fill, colour) => {
    const ratio = contrastRatio(linearSrgbOf(palette[role]), colour);
    expect(ratio, `${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
  });
});

test("the contrast maths matches WCAG for black on white", () => {
  expect(contrastRatio([0, 0, 0], [1, 1, 1])).toBeCloseTo(21);
});

test("oklch converts to hex", () => {
  expect(oklchToHex("oklch(1 0 0)")).toBe("#ffffff");
  expect(oklchToHex("oklch(0 0 0 / 50%)")).toBe("#00000080");
});
