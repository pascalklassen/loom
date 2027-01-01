// Code journey, in the workbench: the three code surfaces, a file tab, a
// diff tab and a markdown tab's code block, load under the server's CSP with no
// violation, and colour the same tokens the same way, on both sides of a theme.

import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { runGit } from "../apps/server/src/git/git-runner.ts";
import {
  addProject,
  expect,
  openBrowserTab,
  openCode,
  openSettings,
  sidebar,
  startWorkspace,
  stepBack,
  test,
  themeChoice,
} from "./fixtures.ts";

// The stories' sample (apps/web/src/code/code-samples.ts), which e2e's
// project can't import: a file at the base, its change, and the change in a
// markdown code block.
const sampleOriginal = `import { readFile } from "node:fs/promises";

/** Counts the lines of a file. */
export async function countLines(path: string): Promise<number> {
  const text = await readFile(path, "utf8");
  return text.split("\\n").length;
}
`;
const sampleModified = `import { readFile } from "node:fs/promises";

// Counts lines, ignoring a trailing newline.
export async function countLines(path: string, limit = 10_000): Promise<number> {
  const text = await readFile(path, "utf8");
  const lines = text.replace(/\\n$/, "").split("\\n");
  return Math.min(lines.length, limit);
}
`;
const sampleMarkdown = `The change in \`countLines\`:

\`\`\`ts
${sampleModified.trimEnd()}
\`\`\`
`;

const mod = process.platform === "darwin" ? "Meta" : "Control";
/** Each surface, and the tab that shows it. */
const surfaces = [
  ["file-view", "count-lines.ts"],
  ["review-diff", "count-lines.ts · Diff"],
  ["code-block", "README.md"],
] as const;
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

/** The tokens' colours on each surface, each read with its tab in front. */
async function coloursBySurface(page: Page) {
  const result: Record<string, string[]> = {};
  for (const [surface, tab] of surfaces) {
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await expect(page.locator(`[data-code-surface="${surface}"]`)).toBeVisible();
    await expect(page.locator(`[data-code-surface="${surface}"][aria-busy="true"]`)).toHaveCount(0);
    result[surface] = [];
    for (const token of tokens)
      result[surface].push(await page.evaluate<string>(colourOf(surface, token)));
  }
  return result;
}

/** "same" when every surface shows each token in the file view's colour, else the colours. */
function sameColours(colours: Record<string, string[]>): string {
  const reference = JSON.stringify(colours["file-view"]);
  const same = surfaces.every(([surface]) => JSON.stringify(colours[surface]) === reference);
  return same && !reference.includes("missing") ? "same" : JSON.stringify(colours);
}

async function runFromPalette(page: Page, query: string) {
  await page.keyboard.press(`${mod}+K`);
  await page.keyboard.type(query);
  await page.keyboard.press("Enter");
}

test("code tabs load under the CSP and share their colours", async ({ window, repo, userData }) => {
  // A Project holding the sample, in a file and in a markdown code block.
  const path = await repo("code-views");
  writeFileSync(join(path, "count-lines.ts"), sampleOriginal);
  writeFileSync(join(path, "README.md"), sampleMarkdown);
  await runGit(["add", "."], { cwd: path, kind: "write" });
  await runGit(
    ["-c", "user.name=Loom Test", "-c", "user.email=test@loom.invalid", "commit", "-m", "Sample"],
    { cwd: path, kind: "write" },
  );

  const errors: string[] = [];
  window.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  // Loom's own page too, from its start: a font or a script the policy refuses is an error here.
  await window.reload();
  await sidebar(window);
  await expect.poll(() => window.evaluate("document.hasFocus()")).toBe(true);
  // Before Monaco first loads, which opening the first file tab does.
  await window.evaluate(`
    globalThis.cspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) =>
      globalThis.cspViolations.push(event.violatedDirective + " " + event.blockedURI));
  `);

  // A Workspace, whose Worktree gets the sample's change from outside Loom.
  await addProject(window, path);
  await startWorkspace(window, "code-views", "hello");
  const worktrees = join(userData, "worktrees");
  let changed = "";
  await expect
    .poll(() => {
      // The Workspace's Worktree is the only checkout under the root.
      const found = existsSync(worktrees)
        ? readdirSync(worktrees, { recursive: true, encoding: "utf8" }).find((entry) =>
            /(^|[\\/])count-lines\.ts$/.test(entry),
          )
        : undefined;
      changed = found ? join(worktrees, found) : "";
      return changed;
    })
    .not.toBe("");
  writeFileSync(changed, sampleModified);

  // Each surface in its own tab: the file and the markdown kept, the diff from Changes.
  await openCode(window, "Files");
  const treeFile = (name: string) => window.getByRole("treeitem", { name, exact: true });
  await treeFile("README.md").dblclick();
  await treeFile("count-lines.ts").dblclick();
  await expect(window.locator('[data-code-surface="file-view"] .view-lines')).toContainText(
    "10_000",
  );
  await openCode(window, "Changes");
  await window.getByRole("button", { name: /^count-lines\.ts modified/ }).click();
  await expect(window.locator('[data-code-surface="review-diff"]')).toHaveAttribute(
    "aria-busy",
    "false",
  );

  for (const appearance of ["Use the light appearance", "Use the dark appearance"]) {
    await runFromPalette(window, appearance);
    // Polled: Monaco repaints a moment after the side changes.
    await expect.poll(async () => sameColours(await coloursBySurface(window))).toBe("same");
    const fileView = (await coloursBySurface(window))["file-view"]!;
    expect(fileView).not.toContain("missing");
    // Highlighted, not one colour for everything.
    expect(new Set(fileView).size).toBe(tokens.length);
  }

  // Another theme reaches every surface.
  const loom = (await coloursBySurface(window))["file-view"]!;
  await openSettings(window);
  await themeChoice(window, "Atom One").click();
  await stepBack(window);
  await expect.poll(async () => sameColours(await coloursBySurface(window))).toBe("same");
  expect((await coloursBySurface(window))["file-view"]).not.toEqual(loom);

  expect(await window.evaluate("globalThis.cspViolations")).toEqual([]);
  expect(errors).toEqual([]);
});

const editor = (page: Page) => page.locator('[data-code-surface="file-view"] .view-lines');
const draftOf = (page: Page, file: string) =>
  page.getByRole("tab", { name: file, exact: true, description: "Unsaved changes" });

test("two windows of a browser keep each other's Drafts", async ({ app, window, repo }) => {
  const path = await repo("two-windows");
  writeFileSync(join(path, "one.txt"), "one\n");
  writeFileSync(join(path, "two.txt"), "two\n");
  await runGit(["add", "."], { cwd: path, kind: "write" });
  await runGit(
    ["-c", "user.name=Loom Test", "-c", "user.email=test@loom.invalid", "commit", "-m", "Files"],
    { cwd: path, kind: "write" },
  );
  await addProject(window, path);
  await startWorkspace(window, "two-windows", "hello");
  const { pathname } = new URL(window.url());

  const { browser, tab: first } = await openBrowserTab(app);
  try {
    const second = await first.context().newPage();
    const open = async (page: Page, file: string) => {
      await page.goto(new URL(`${pathname}/code?tab=file:${file}`, first.url()).href);
      await expect(editor(page)).toContainText(file.slice(0, 3));
    };
    const type = async (page: Page, text: string) => {
      await page.bringToFront();
      await editor(page).click();
      await page.keyboard.press(`${mod}+End`);
      await page.keyboard.type(text);
      await expect(editor(page)).toContainText(text);
    };

    // Each its own file, opened before the other window had a Draft.
    await open(first, "one.txt");
    await open(second, "two.txt");
    await type(first, "from the first");
    await type(second, "from the second");
    await first.reload();
    await expect(editor(first)).toContainText("from the first");

    // The other window's file, with its Draft; both go on in it.
    await open(first, "two.txt");
    await expect(editor(first)).toContainText("from the second");
    await type(first, ", then the first");
    await expect(editor(second)).toContainText("from the second, then the first");
    await type(second, ", then the second");
    await expect(editor(first)).toContainText("then the first, then the second");

    // Saved in one, it is saved in both.
    await expect(draftOf(first, "two.txt")).toBeVisible();
    await second.getByRole("button", { name: "Save", exact: true }).click();
    await expect(draftOf(second, "two.txt")).toHaveCount(0);
    await expect(draftOf(first, "two.txt")).toHaveCount(0);
    await expect(editor(first)).toContainText("then the first, then the second");
    await expect(first.getByRole("group", { name: "Changed on disk" })).toHaveCount(0);
  } finally {
    await browser.close();
  }
});
