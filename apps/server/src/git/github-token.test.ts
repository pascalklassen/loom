// The GitHub token the desktop's updater reads private releases with: gh's
// own, or none when gh has none.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { githubToken } from "./github-token.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "loom-gh-token-"));
});
afterEach(() => {
  delete process.env.LOOM_FAKE_GH;
  rmSync(dir, { recursive: true, force: true });
});

/** A stand-in gh that runs `body` with its arguments in `args`. */
function fakeGh(body: string): void {
  const path = join(dir, "gh.cjs");
  writeFileSync(path, `const args = process.argv.slice(2);\n${body}\n`);
  process.env.LOOM_FAKE_GH = path;
}

test("it is what `gh auth token` prints for github.com, trimmed", async () => {
  fakeGh(`
    if (args.join(" ") !== "auth token --hostname github.com") process.exit(2);
    process.stdout.write("gho_example\\n");
  `);
  expect(await githubToken()).toBe("gho_example");
});

test("signed out, or printing nothing, means no token", async () => {
  fakeGh(`process.stderr.write("no oauth token found for github.com\\n"); process.exit(1);`);
  expect(await githubToken()).toBeNull();
  fakeGh(`process.stdout.write("\\n");`);
  expect(await githubToken()).toBeNull();
});
