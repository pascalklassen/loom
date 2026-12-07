// Phase 2 journey: the three code surfaces load under the server's CSP with
// no violation, and colour the same tokens the same way, in both themes.

import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

const mod = process.platform === "darwin" ? "Meta" : "Control";
const surfaces = ["file-view", "review-diff", "code-block"] as const;
// Tokens of different kinds: keyword, function name, string, type, number.
const tokens = ["export", "countLines", '"utf8"', "Promise", "10_000"];

// In-page code is a string: e2e is typed without the DOM library.
const colourOf = (surface: string, token: string) => `(() => {
  const root = document.querySelector('[data-code-surface="${surface}"]');
  const span = [...root.querySelectorAll("span")].find(
    (element) => element.children.length === 0 && element.textContent.trim() === ${JSON.stringify(token)},
  );
  return span ? getComputedStyle(span).color : "missing";
})()`;

async function coloursBySurface(page: Page) {
  const result: Record<string, string[]> = {};
  for (const surface of surfaces) {
    result[surface] = [];
    for (const token of tokens)
      result[surface].push(await page.evaluate<string>(colourOf(surface, token)));
  }
  return result;
}

/** "same" when every surface shows each token in the file view's colour, else the colours. */
function sameColours(colours: Record<string, string[]>): string {
  const reference = JSON.stringify(colours["file-view"]);
  const same = surfaces.every((surface) => JSON.stringify(colours[surface]) === reference);
  return same && !reference.includes("missing") ? "same" : JSON.stringify(colours);
}

async function runFromPalette(page: Page, query: string) {
  await page.keyboard.press(`${mod}+K`);
  await page.keyboard.type(query);
  await page.keyboard.press("Enter");
}

test("code views load under the CSP and share their colours", async ({ window }) => {
  const errors: string[] = [];
  window.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await expect(window.getByRole("main").getByRole("heading", { level: 1 })).toHaveText("Projects");
  await expect.poll(() => window.evaluate("document.hasFocus()")).toBe(true);
  await window.evaluate(`
    globalThis.cspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) =>
      globalThis.cspViolations.push(event.violatedDirective + " " + event.blockedURI));
  `);

  // A client-side navigation, so the listener above sees Monaco load.
  await runFromPalette(window, "Code views");
  for (const surface of surfaces) {
    await expect(window.locator(`[data-code-surface="${surface}"]`)).toBeVisible();
  }
  await expect(window.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 });

  for (const theme of ["Use the light theme", "Use the soft dark theme"]) {
    await runFromPalette(window, theme);
    // Polled: Monaco repaints a moment after the theme changes.
    await expect.poll(async () => sameColours(await coloursBySurface(window))).toBe("same");
    const fileView = (await coloursBySurface(window))["file-view"]!;
    expect(fileView).not.toContain("missing");
    // Highlighted, not one colour for everything.
    expect(new Set(fileView).size).toBe(tokens.length);
  }

  expect(await window.evaluate("globalThis.cspViolations")).toEqual([]);
  expect(errors).toEqual([]);
});
