import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { chromeColours, lineColours, menuPointFromPage, overlayFromPage } from "./title-bar.ts";

/** A token's value as one side of tokens.css writes it. */
const tokenOf = (side: string, name: string) =>
  new RegExp(`--${name}: (#[0-9a-f]{6});`).exec(side)?.[1];

const look = (side: string, on = "background") => ({
  color: tokenOf(side, on),
  symbolColor: tokenOf(side, "foreground"),
});

test("until the page reports its colours, the window has those of the tokens", () => {
  const css = readFileSync(
    new URL("../../../../packages/ui/src/styles/tokens.css", import.meta.url),
    "utf8",
  );
  const [light, dark] = css.split("\n.dark {") as [string, string];
  expect(chromeColours).toEqual({ light: look(light), dark: look(dark) });
  expect(lineColours).toEqual({ light: look(light, "sidebar"), dark: look(dark, "sidebar") });
});

test("the page's overlay is taken in hex, its height scaled by the zoom", () => {
  expect(overlayFromPage({ color: "#16171a", symbolColor: "#C0C2C9", height: 47 }, 1.25)).toEqual({
    color: "#16171a",
    symbolColor: "#C0C2C9",
    height: 59,
  });
  expect(overlayFromPage({ color: "red", symbolColor: "#c0c2c9", height: 47 }, 1)).toBeNull();
  expect(overlayFromPage({ color: "#16171a", symbolColor: "#c0c2c9" }, 1)).toBeNull();
  expect(overlayFromPage({ color: "#16171a", symbolColor: "#c0c2c9", height: 4000 }, 1)).toBeNull();
  expect(overlayFromPage(null, 1)).toBeNull();
});

test("the menu opens at the page's point, scaled by the zoom", () => {
  expect(menuPointFromPage({ x: 40, y: 47.5 }, 1)).toEqual({ x: 40, y: 48 });
  expect(menuPointFromPage({ x: 40, y: 48 }, 1.5)).toEqual({ x: 60, y: 72 });
  expect(menuPointFromPage({ x: -1, y: 0 }, 1)).toBeNull();
  expect(menuPointFromPage({ x: Number.NaN, y: 0 }, 1)).toBeNull();
  expect(menuPointFromPage("40,48", 1)).toBeNull();
});
