// `pnpm fixtures:shot`: screenshot component fixtures with headless Chromium.
//
//   pnpm fixtures:shot <pattern>... [--theme light|dark|both] [--out <dir>]
//   pnpm fixtures:shot --list
//
// A pattern is a fixture id (`ui/components/button:allVariants`), a file id
// (`ui/components/button`, every fixture in the file), or a glob with `*`
// (`ui/*`). PNGs go to .cache/fixtures/ as `<id>.<theme>.png`, with `/` and `:`
// turned into `_`. Exits non-zero when a fixture fails to render or logs an
// error.

import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const repoRoot = join(import.meta.dirname, "..", "..");
const webDir = join(repoRoot, "apps", "web");

// In-page expressions are strings: this file is typed without the DOM library.

const frameWidth = `Math.ceil(document.querySelector("[data-fixture-frame]").getBoundingClientRect().width)`;

/**
 * The frame's bottom, or lower if something fixed was portaled to <body> (a
 * dialog, a toast). Not every element: an editor's virtual content is clipped
 * but reports its full height.
 */
const contentHeight = `Math.ceil(Math.max(
  document.querySelector("[data-fixture-frame]").getBoundingClientRect().bottom,
  ...[...document.body.children]
    .filter((portal) => portal.id !== "root" && portal.tagName !== "SCRIPT")
    .flatMap((portal) => [portal, ...portal.querySelectorAll("*")])
    .filter((element) => getComputedStyle(element).position === "fixed")
    .map((element) => element.getBoundingClientRect().bottom))) + 16`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    theme: { type: "string", default: "both" },
    out: { type: "string", default: join(repoRoot, ".cache", "fixtures") },
    list: { type: "boolean", default: false },
  },
});

const themes = values.theme === "both" ? ["light", "dark"] : [values.theme];
if (!themes.every((theme) => theme === "light" || theme === "dark")) {
  fail(`Bad --theme: ${values.theme}. Use light, dark or both.`);
}
if (!values.list && positionals.length === 0) fail("Name a fixture, a file or a glob, or --list.");

// vite is the web app's dependency; @playwright/test is the root's.
const { createServer } = await import(
  pathToFileURL(createRequire(join(webDir, "package.json")).resolve("vite")).href
);
const { chromium } = createRequire(join(repoRoot, "package.json"))("@playwright/test");

const server = await createServer({
  root: webDir,
  configFile: join(webDir, "vite.config.ts"),
  logLevel: "error",
  server: { host: "127.0.0.1", port: 0, strictPort: false, hmr: false },
});
await server.listen();
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch();
let failures = 0;

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  /** @type {string[]} */
  let errors = [];
  page.on("console", (/** @type {any} */ message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (/** @type {Error} */ error) => errors.push(error.message));

  await page.goto(`${origin}/fixtures`);
  /** @type {string[]} */
  const ids = await page.evaluate("window.loomFixtureIds");

  if (values.list) {
    console.log(ids.join("\n"));
  } else {
    const chosen = ids.filter((id) => positionals.some((pattern) => matches(pattern, id)));
    if (chosen.length === 0) fail(`No fixture matches ${positionals.join(", ")}.`);
    mkdirSync(values.out, { recursive: true });

    for (const id of chosen) {
      for (const theme of themes) {
        errors = [];
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.goto(`${origin}/fixtures?id=${encodeURIComponent(id)}&theme=${theme}`);
        await page.waitForSelector("body[data-fixture-ready], body[data-fixture-error]", {
          state: "attached",
        });
        const renderError = await page.evaluate("document.body.dataset.fixtureError");
        if (renderError !== undefined || errors.length > 0) {
          failures++;
          console.error(`✗ ${id} (${theme})`);
          for (const error of [renderError, ...errors].filter(Boolean)) {
            // The first line; React appends a long component stack.
            console.error(`  ${String(error).split("\n")[0]}`);
          }
          continue;
        }
        // Narrow to the frame's width, then fit the height to everything on the
        // page, including content portaled to <body> such as dialogs.
        const width = await page.evaluate(frameWidth);
        await page.setViewportSize({ width, height: 800 });
        const height = await page.evaluate(contentHeight);
        await page.setViewportSize({ width, height });
        const path = join(values.out, `${id.replaceAll(/[/:]/g, "_")}.${theme}.png`);
        await page.screenshot({ path, animations: "disabled" });
        console.log(relative(repoRoot, path));
      }
    }
  }
} finally {
  await browser.close();
  await server.close();
}
process.exit(failures > 0 ? 1 : 0);

/**
 * @param {string} pattern
 * @param {string} id
 */
function matches(pattern, id) {
  if (pattern.includes("*")) {
    const source = pattern.split("*").map((part) => part.replaceAll(/[.+?^${}()|[\]\\]/g, "\\$&"));
    return new RegExp(`^${source.join(".*")}$`).test(id);
  }
  return id === pattern || id.startsWith(`${pattern}:`);
}

/** @param {string} message */
function fail(message) {
  console.error(message);
  process.exit(1);
}
