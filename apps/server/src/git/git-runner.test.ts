import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { CommandError, runGit } from "./git-runner.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "loom-git-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

test("runs git in a directory and returns its output", async () => {
  await runGit(["init", "--initial-branch=trunk"], { cwd: dir, kind: "write" });
  const { stdout } = await runGit(["symbolic-ref", "--short", "HEAD"], { cwd: dir, kind: "read" });
  expect(stdout.trim()).toBe("trunk");
});

test("passes input on stdin", async () => {
  await runGit(["init"], { cwd: dir, kind: "write" });
  const { stdout } = await runGit(["hash-object", "--stdin"], {
    cwd: dir,
    kind: "read",
    input: "hello\n",
  });
  expect(stdout.trim()).toBe("ce013625030ba8dba906f756967f9e9ca394464a");
});

test("calls run in English with every prompt off", async () => {
  // A shell alias prints the environment git hands its children.
  const { stdout } = await runGit(["-c", "alias.show-env=!env", "show-env"], {
    cwd: dir,
    kind: "read",
  });
  const env = new Map(
    stdout
      .split("\n")
      .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
  );
  expect(env.get("LC_ALL")).toBe("C");
  expect(env.get("GIT_TERMINAL_PROMPT")).toBe("0");
  expect(env.get("GIT_SSH_COMMAND")).toBe(process.env.GIT_SSH_COMMAND ?? "ssh -o BatchMode=yes");
});

test("a failing call rejects with its exit code and English stderr", async () => {
  const call = runGit(["rev-parse", "--show-toplevel"], { cwd: dir, kind: "read" });
  await expect(call).rejects.toBeInstanceOf(CommandError);
  await expect(call).rejects.toMatchObject({
    failure: "exit",
    exitCode: 128,
    stderr: expect.stringMatching(/not a git repository/),
  });
});

test("a hung call is killed, with its children, when its timeout expires", async () => {
  const started = Date.now();
  // git starts a shell, which starts sleep: a tree, as with ssh under fetch.
  const call = runGit(["-c", "alias.hang=!sleep 60", "hang"], {
    cwd: dir,
    kind: "read",
    timeoutMs: 300,
  });
  await expect(call).rejects.toMatchObject({ failure: "timeout" });
  // Sooner than the runner's 2 s grace for a tree that won't die: killing
  // git's children closed the pipes they held.
  expect(Date.now() - started).toBeLessThan(1900);
}, 15_000);

test("a git that isn't installed rejects as a spawn failure", async () => {
  const path = process.env.PATH;
  process.env.PATH = dir;
  try {
    await expect(runGit(["--version"], { cwd: dir, kind: "read" })).rejects.toMatchObject({
      failure: "spawn",
    });
  } finally {
    process.env.PATH = path;
  }
});
