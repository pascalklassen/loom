// Search in Code over the wire: which files it looks through, what matches,
// where it stops, and that a search nobody waits for any more ends. What the
// person typed is only ever text to find, whatever git would make of it.

import { execFileSync } from "node:child_process";
import {
  closeSync,
  constants,
  mkdirSync,
  mkdtempSync,
  openSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { FoundInCode } from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { runGit } from "../git/git-runner.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let server: SpawnedServer;
let wire: WsClient;
let repo: string;
let projectId: string;
const folders: string[] = [];

/** A repository with these files committed, whatever its `.gitignore` says of them. */
async function repoWith(name: string, files: Record<string, string | Buffer>): Promise<string> {
  const path = await makeRepo(name);
  folders.push(dirname(path));
  for (const [file, content] of Object.entries(files)) write(path, file, content);
  await runGit(["add", "--force", "--all"], { cwd: path, kind: "write" });
  await runGit(["-c", "user.name=T", "-c", "user.email=t@t.invalid", "commit", "-m", "Files"], {
    cwd: path,
    kind: "write",
  });
  return path;
}

function write(root: string, file: string, content: string | Buffer): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), content);
}

beforeAll(async () => {
  repo = await repoWith("searched", {
    ".gitignore": "dist/\n",
    "src/fade.ts": "export const fade = 4;\n\nexport const crossfade = fade * 2;\n",
    "src/words.txt": [
      "Übergabe um neun",
      "die übergabe",
      "C:\\Eigene Dateien",
      "a.*b",
      "axxb",
      "--untracked",
      "-e fade",
      "$(touch pwned) `id` ; rm 'x' \"y\"",
      "first",
      "second",
    ].join("\n"),
    // Ignored, and git knows it all the same.
    "dist/kept.js": "keptOnPurpose();\n",
    "logo.bin": Buffer.from("fade\0binary"),
  });
  // Not committed: a new file, an ignored one, and a change to a known one.
  write(repo, "notes.txt", "a new fade\r\n");
  write(repo, "dist/bundle.js", "fade();\nkeptOnPurpose();\n");
  const worktrees = mkdtempSync(join(tmpdir(), "loom-wire-worktrees-"));
  folders.push(worktrees);
  server = await spawnServer(["--agent", "fake", "--worktree-root", worktrees]);
  wire = await connectClient(server);
  projectId = (await wire.client.project.add({ path: repo })).id;
});
afterAll(async () => {
  wire?.close();
  await server?.stop();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

const find = (text: string, how: { matchCapitals?: boolean; wholeWords?: boolean } = {}) =>
  wire.client.files.search({
    checkout: { projectId },
    text,
    matchCapitals: how.matchCapitals ?? false,
    wholeWords: how.wholeWords ?? false,
  });

/** What was found, as `path:line`. */
const places = (found: FoundInCode) =>
  found.files.flatMap(({ path, lines }) => lines.map(({ line }) => `${path}:${line}`));

test("known and new files are searched, ignored and binary ones aren't, by file and line", async () => {
  expect(await find("fade")).toEqual({
    files: [
      {
        path: "notes.txt",
        lines: [{ line: 1, text: "a new fade", matches: [{ start: 6, end: 10 }] }],
      },
      {
        path: "src/fade.ts",
        lines: [
          { line: 1, text: "export const fade = 4;", matches: [{ start: 13, end: 17 }] },
          {
            line: 3,
            text: "export const crossfade = fade * 2;",
            matches: [
              { start: 18, end: 22 },
              { start: 25, end: 29 },
            ],
          },
        ],
      },
      {
        path: "src/words.txt",
        lines: [{ line: 7, text: "-e fade", matches: [{ start: 3, end: 7 }] }],
      },
    ],
    stopped: false,
  });
});

test("a file git knows is searched even where .gitignore names it", async () => {
  expect(places(await find("keptOnPurpose"))).toEqual(["dist/kept.js:1"]);
});

test("capitals matter only when asked, beyond English too", async () => {
  expect(places(await find("ÜBERGABE"))).toEqual(["src/words.txt:1", "src/words.txt:2"]);
  expect(places(await find("Übergabe", { matchCapitals: true }))).toEqual(["src/words.txt:1"]);
});

test("whole words leave out parts of words, beyond English too", async () => {
  const found = await find("fade", { wholeWords: true });
  expect(places(found)).toEqual([
    "notes.txt:1",
    "src/fade.ts:1",
    "src/fade.ts:3",
    "src/words.txt:7",
  ]);
  expect(found.files[1]?.lines[1]).toEqual({
    line: 3,
    text: "…ossfade = fade * 2;",
    matches: [{ start: 11, end: 15 }],
  });
  // "ü" is a letter: what follows it is no word of its own.
  expect(places(await find("bergabe", { wholeWords: true }))).toEqual([]);
});

test.each([
  ["a pattern", "a.*b", ["src/words.txt:4"]],
  ["one of git's options", "--untracked", ["src/words.txt:6"]],
  ["an option with a value", "-e fade", ["src/words.txt:7"]],
  ["what would end git's quoting", "C:\\Eigene", ["src/words.txt:3"]],
  ["a shell's commands", "$(touch pwned) `id` ; rm 'x' \"y\"", ["src/words.txt:8"]],
  ["a line break, which no line holds", "first\nsecond", []],
  ["two lines of their own", "axxb\r\nfirst", []],
  ["a byte git can't be given", "fade\0", []],
])("typed text is only searched for: %s", async (_, text, expected) => {
  for (const wholeWords of [false, true]) {
    expect(places(await find(text, { wholeWords }))).toEqual(expected);
  }
  expect((await wire.client.files.tree({ checkout: { projectId } })).paths).not.toContain("pwned");
});

test("a search stops at 1,000 lines and says so", async () => {
  const many = await repoWith("many", {
    "a.txt": "needle\n".repeat(700),
    "b.txt": "needle\n".repeat(700),
  });
  const { id } = await wire.client.project.add({ path: many });
  const found = await wire.client.files.search({
    checkout: { projectId: id },
    text: "needle",
    matchCapitals: false,
    wholeWords: false,
  });
  expect(found.stopped).toBe(true);
  expect(found.files.map(({ path, lines }) => [path, lines.length])).toEqual([
    ["a.txt", 700],
    ["b.txt", 300],
  ]);
});

test("part-words aren't counted: a whole word after 1,200 lines of them is found", async () => {
  const parts = await repoWith("parts", {
    // git takes "ü" for no letter, so it finds "bergabe" in "Übergabe".
    "a.txt": "concatenate\nÜbergabe\n".repeat(1200),
    "b.txt": "cat\nbergabe\n",
  });
  const { id } = await wire.client.project.add({ path: parts });
  for (const [text, line] of [
    ["cat", 1],
    ["bergabe", 2],
  ] as const) {
    expect(
      await wire.client.files.search({
        checkout: { projectId: id },
        text,
        matchCapitals: false,
        wholeWords: true,
      }),
    ).toEqual({
      files: [
        { path: "b.txt", lines: [{ line, text, matches: [{ start: 0, end: text.length }] }] },
      ],
      stopped: false,
    });
  }
});

test("a line starts shortly before a match that a narrow list would hide", async () => {
  const hosted = 'if (window.location.hostname.endsWith(".example.com")) return hosted("loom");';
  const wide = await repoWith("wide", {
    "a.ts": `  ${hosted}\n  return hosted("loom");\n`,
  });
  const { id } = await wire.client.project.add({ path: wide });
  const found = await wire.client.files.search({
    checkout: { projectId: id },
    text: "loom",
    matchCapitals: false,
    wholeWords: false,
  });
  expect(found.files[0]?.lines).toEqual([
    { line: 1, text: '…n hosted("loom");', matches: [{ start: 11, end: 15 }] },
    // One that shows its match keeps its start.
    { line: 2, text: 'return hosted("loom");', matches: [{ start: 15, end: 19 }] },
  ]);
});

test("a long line is cut to what surrounds its first match", async () => {
  const long = await repoWith("long", {
    "min.js": `    ${"x".repeat(5000)}needle${"y".repeat(5000)}\n`,
  });
  const { id } = await wire.client.project.add({ path: long });
  const found = await wire.client.files.search({
    checkout: { projectId: id },
    text: "needle",
    matchCapitals: false,
    wholeWords: false,
  });
  const line = found.files[0]?.lines[0];
  expect(line?.text).toMatch(/^…x{10}needley+$/);
  expect(line?.text.length).toBeLessThan(400);
  expect(line?.matches).toEqual([{ start: 11, end: 17 }]);
});

// Windows has no named pipes in its folders.
test.skipIf(process.platform === "win32")("a search given up ends its git", async () => {
  const slow = await repoWith("slow", { "a.txt": "needle\n" });
  const { id } = await wire.client.project.add({ path: slow });
  // git waits on its list of ignored files: a pipe that says nothing.
  const pipe = join(dirname(slow), "ignored");
  execFileSync("mkfifo", [pipe]);
  await runGit(["config", "core.excludesFile", pipe], { cwd: slow, kind: "write" });
  const typingOn = new AbortController();
  const search = wire.client.files
    .search(
      { checkout: { projectId: id }, text: "needle", matchCapitals: false, wholeWords: false },
      { signal: typingOn.signal },
    )
    .catch((error: unknown) => error);
  // The pipe opens for writing once git reads it.
  const writer = await vi.waitFor(() => openSync(pipe, constants.O_WRONLY | constants.O_NONBLOCK), {
    timeout: 10_000,
  });
  try {
    typingOn.abort();
    // And breaks once git is gone.
    await vi.waitFor(() => expect(() => writeSync(writer, "#\n")).toThrow(/EPIPE/), {
      timeout: 10_000,
    });
    await search;
  } finally {
    closeSync(writer);
  }
});
