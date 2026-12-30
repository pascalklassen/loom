// `pnpm stories:shot`: screenshot Storybook stories with headless Chromium.
//
//   pnpm stories:shot <pattern>... [--theme light|dark|both] [--viewport 390x844] [--out <dir>]
//   pnpm stories:shot --list
//
// A pattern is a story id (`components-button--default`), a component id
// (`components-button`, every story of it), or a glob with `*` (`shell-*`).
// Ids are what `--list` prints. It starts its own Storybook on a free port.
// PNGs go to .cache/stories/ as `<id>.<theme>.png`, cut to what the story drew
// (dialogs and other portals included). A story is drawn at its own viewport,
// else at 1280 by 800, and a phone's or a tablet's under touch, as in its test
// (apps/web/.storybook/touch.ts); --viewport draws every story at another size,
// where a play function that counts on its own may fail. Exits non-zero when a
// story fails to render, logs an error, or its play function fails.

import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { join, relative } from "node:path";
import { parseArgs } from "node:util";

const repoRoot = join(import.meta.dirname, "..", "..");
const webDir = join(repoRoot, "apps", "web");

// In-page expressions are strings: this file is typed without the DOM library.

/** The story's box: the root's content, or lower if something fixed was portaled to <body>. */
const drawnBox = `(() => {
  const root = document.getElementById("storybook-root");
  const boxes = [...root.children, ...[...document.body.children]
    .filter((portal) => portal.id !== "storybook-root" && portal.id !== "storybook-docs" && portal.tagName !== "SCRIPT")
    .flatMap((portal) => [portal, ...portal.querySelectorAll("*")])
    .filter((element) => getComputedStyle(element).position === "fixed")]
    .map((element) => element.getBoundingClientRect())
    .filter((box) => box.width > 0 && box.height > 0);
  // Nothing drawn (a story whose play closed what it opened): the whole viewport.
  if (boxes.length === 0) return { width: innerWidth, height: innerHeight, long: false };
  const right = Math.max(...boxes.map((box) => box.right));
  const bottom = Math.max(...boxes.map((box) => box.bottom));
  // A page longer than the viewport is shown whole, from its top.
  const { scrollHeight } = document.documentElement;
  return {
    width: Math.ceil(right) + 16,
    height: scrollHeight > innerHeight ? scrollHeight : Math.ceil(bottom + scrollY) + 16,
    long: scrollHeight > innerHeight,
  };
})()`;

/**
 * Settled: Storybook shows the story (or its error), the theme decorator has put
 * the theme on <html>, nothing is aria-busy (an editor still loading), two
 * frames, then every running animation that ends.
 * @param {string} theme
 */
const settled = (theme) => `(async () => {
  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  const deadline = performance.now() + 10_000;
  const shown = () => document.body.classList.contains("sb-show-main") || document.body.classList.contains("sb-show-errordisplay");
  const themed = () => document.documentElement.classList.contains("${theme}");
  while ((!shown() || !themed() || document.querySelector("[aria-busy='true']")) && performance.now() < deadline) {
    await nextFrame();
  }
  await nextFrame();
  await nextFrame();
  const ending = document.getAnimations()
    // Nor does one that goes by scrolling end.
    .filter((animation) => animation.timeline === document.timeline && animation.effect?.getComputedTiming().iterations !== Infinity);
  // One that is taken away with its element never finishes.
  await Promise.allSettled(ending.map((animation) => animation.finished));
  return document.body.classList.contains("sb-show-errordisplay")
    ? (document.getElementById("error-message")?.textContent ?? "Storybook showed an error")
    : null;
})()`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    theme: { type: "string", default: "both" },
    viewport: { type: "string" },
    out: { type: "string", default: join(repoRoot, ".cache", "stories") },
    list: { type: "boolean", default: false },
  },
});

const themes = values.theme === "both" ? ["light", "dark"] : [values.theme];
if (!themes.every((theme) => theme === "light" || theme === "dark")) {
  fail(`Bad --theme: ${values.theme}. Use light, dark or both.`);
}
const viewportMatch = /^(\d+)x(\d+)$/.exec(values.viewport ?? "1280x800");
if (!viewportMatch) fail(`Bad --viewport: ${values.viewport}. Use WIDTHxHEIGHT, e.g. 390x844.`);
const viewport = { width: Number(viewportMatch[1]), height: Number(viewportMatch[2]) };
if (!values.list && positionals.length === 0)
  fail("Name a story, a component or a glob, or --list.");

// storybook is the web app's dependency (pnpm links it into its node_modules;
// the package exports no bin path); @playwright/test is the root's.
const storybookBin = join(webDir, "node_modules", "storybook", "dist", "bin", "dispatcher.js");
const { chromium } = createRequire(join(repoRoot, "package.json"))("@playwright/test");

const port = await freePort();
const origin = `http://127.0.0.1:${port}`;
const storybook = spawn(
  process.execPath,
  [storybookBin, "dev", "--ci", "--quiet", "--exact-port", "-p", String(port), "-h", "127.0.0.1"],
  {
    cwd: webDir,
    env: { ...process.env, STORYBOOK_DISABLE_TELEMETRY: "1" },
    stdio: ["ignore", "ignore", "pipe"],
  },
);
let storybookLog = "";
storybook.stderr.on("data", (chunk) => (storybookLog += chunk));

const browser = await chromium.launch();
let failures = 0;

try {
  /** @type {{ id: string; type: string }[]} */
  const stories = Object.values((await storyIndex()).entries).filter(
    (entry) => entry.type === "story",
  );
  const ids = stories.map((story) => story.id).toSorted();

  if (values.list) {
    console.log(ids.join("\n"));
  } else {
    const chosen = ids.filter((id) => positionals.some((pattern) => matches(pattern, id)));
    if (chosen.length === 0) fail(`No story matches ${positionals.join(", ")}.`);
    mkdirSync(values.out, { recursive: true });
    const page = await browser.newPage({ viewport });
    const devtools = await page.context().newCDPSession(page);
    await page.exposeFunction("loomSetTouch", (/** @type {boolean} */ on) =>
      devtools.send(
        "Emulation.setTouchEmulationEnabled",
        on ? { enabled: true, maxTouchPoints: 5 } : { enabled: false },
      ),
    );
    if (values.viewport === undefined) {
      await page.exposeFunction("loomSetSize", (/** @type {typeof viewport} */ size) =>
        page.setViewportSize(size),
      );
    }
    /** @type {string[]} */
    let errors = [];
    page.on("console", (/** @type {any} */ message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (/** @type {Error} */ error) => errors.push(error.message));

    for (const id of chosen) {
      for (const theme of themes) {
        errors = [];
        await page.setViewportSize(viewport);
        const renderError = await showStory(page, id, theme);
        if (renderError !== null || errors.length > 0) {
          failures++;
          console.error(`✗ ${id} (${theme})`);
          for (const error of [renderError, ...errors].filter(Boolean)) {
            // The first line; React appends a long component stack.
            console.error(`  ${String(error).split("\n")[0]}`);
          }
          continue;
        }
        const box = await page.evaluate(drawnBox);
        const size = page.viewportSize() ?? viewport;
        const clip = {
          x: 0,
          y: 0,
          width: Math.min(box.width, size.width),
          height: box.long ? box.height : Math.min(box.height, size.height),
        };
        const path = join(values.out, `${id}.${theme}.png`);
        await page.screenshot({ path, clip, fullPage: box.long, animations: "disabled" });
        console.log(relative(repoRoot, path));
      }
    }
  }
} finally {
  await browser.close();
  storybook.kill();
}
process.exit(failures > 0 ? 1 : 0);

/**
 * Opens the story and waits for it to settle. Vite reloads the page the first
 * time a story pulls in a dependency it hasn't optimized yet; then try again.
 * @param {any} page
 * @param {string} id
 * @param {string} theme
 * @returns {Promise<string | null>}
 */
async function showStory(page, id, theme) {
  for (let attempt = 1; ; attempt++) {
    try {
      await page.goto(`${origin}/iframe.html?id=${id}&viewMode=story&globals=theme:${theme}`);
      return await page.evaluate(settled(theme));
    } catch (error) {
      const reloaded = /aborted|context was destroyed|navigation/i.test(String(error));
      if (!reloaded || attempt === 3) throw error;
    }
  }
}

/**
 * Polls Storybook's story index until the dev server answers (about 5 s cold).
 * @returns {Promise<{ entries: Record<string, { id: string; type: string }> }>}
 */
async function storyIndex() {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (storybook.exitCode !== null) fail(`Storybook exited:\n${storybookLog}`);
    try {
      const response = await fetch(`${origin}/index.json`);
      if (response.ok) return /** @type {any} */ (await response.json());
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  fail(`Storybook didn't start within two minutes:\n${storybookLog}`);
}

/** @returns {Promise<number>} */
function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = /** @type {import("node:net").AddressInfo} */ (server.address());
      server.close(() => resolve(address.port));
    });
  });
}

/**
 * @param {string} pattern
 * @param {string} id
 */
function matches(pattern, id) {
  if (pattern.includes("*")) {
    const source = pattern.split("*").map((part) => part.replaceAll(/[.+?^${}()|[\]\\]/g, "\\$&"));
    return new RegExp(`^${source.join(".*")}$`).test(id);
  }
  return id === pattern || id.startsWith(`${pattern}--`);
}

/**
 * @param {string} message
 * @returns {never}
 */
function fail(message) {
  console.error(message);
  storybook?.kill();
  process.exit(1);
}
