// The login shell's PATH: read between markers whatever the rc files print,
// given up on after the timeout, and never worse than the server's own PATH.

import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import {
  adoptLoginShellPath,
  mergePaths,
  pathFromShellOutput,
  readLoginShellPath,
} from "./login-shell.ts";

const marker = "__LOOM_SHELL_ENV__";

test("PATH is read between the markers, whatever is printed around them", () => {
  const output = [
    "Welcome back!",
    "PATH=/printed/by/an/rc/file",
    marker,
    "HOME=/home/someone",
    "PATH=/home/someone/.local/bin:/usr/bin",
    "LANG=C.UTF-8",
    marker,
    "PATH=/printed/after",
  ].join("\n");
  expect(pathFromShellOutput(output)).toBe("/home/someone/.local/bin:/usr/bin");
  expect(pathFromShellOutput(`${marker}\nHOME=/x\n${marker}\n`)).toBeNull();
  expect(pathFromShellOutput("PATH=/no/markers")).toBeNull();
});

const pathOf = (...entries: string[]) => entries.join(delimiter);

test("the shell's entries come first, then the server's own it lacks", () => {
  expect(mergePaths(pathOf("/a", "/b"), pathOf("/b", "/c", "", "/a"))).toBe(
    pathOf("/a", "/b", "/c"),
  );
});

test("off Linux, nothing is read and PATH stays", async () => {
  const env = { PATH: "/own", SHELL: "/bin/bash" };
  const source = await adoptLoginShellPath({
    platform: "win32",
    env,
    run: () => Promise.reject(new Error("must not run")),
  });
  expect(source).toEqual({ from: "own", why: null });
  expect(env.PATH).toBe("/own");
});

/** Why Loom got no PATH from a shell, or false when it did. */
async function whyNot(path: string) {
  const read = await readLoginShellPath(path);
  return "why" in read && read.why();
}

describe.runIf(process.platform === "linux")("a real shell", { timeout: 15_000 }, () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "loom-shell-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  /** A stand-in login shell: `body`, then the script Loom passes it ($4). */
  function shell(name: string, body: string): string {
    const path = join(dir, name);
    writeFileSync(path, `#!/bin/sh\n${body}\n`);
    chmodSync(path, 0o755);
    return path;
  }

  test("a shell that prints a greeting first still gives its PATH, merged with the server's", async () => {
    const noisy = shell(
      "noisy",
      'echo "Good morning"; PATH="/from/the/shell:$PATH"; export PATH; eval "$4"',
    );
    const env: NodeJS.ProcessEnv = { SHELL: noisy, PATH: `/only/own${delimiter}/usr/bin` };
    const source = await adoptLoginShellPath({ platform: "linux", env });
    expect(source).toEqual({ from: "login-shell", shell: noisy });
    const entries = env.PATH!.split(delimiter);
    expect(entries[0]).toBe("/from/the/shell");
    expect(entries).toContain("/only/own");
    expect(new Set(entries).size).toBe(entries.length);
  });

  test("a shell that hangs is given up on after the timeout, and PATH stays", async () => {
    const hangs = shell("hangs", "sleep 60");
    const env: NodeJS.ProcessEnv = { SHELL: hangs, PATH: "/own" };
    const started = Date.now();
    const source = await adoptLoginShellPath({ platform: "linux", env, timeoutMs: 300 });
    expect(Date.now() - started).toBeLessThan(5000);
    expect("why" in source && source.why?.()).toBe(`${hangs} didn't finish within 0.3 s`);
    expect(env.PATH).toBe("/own");
  });

  test("a shell that fails, or isn't there, leaves PATH as it was and says why", async () => {
    const fails = shell("fails", "exit 2");
    expect(await whyNot(fails)).toBe(`${fails} exited with 2`);
    const missing = join(dir, "missing");
    expect(await whyNot(missing)).toBe(`${missing} couldn't be started`);
  });

  test("the system's own sh gives a PATH", async () => {
    const read = await readLoginShellPath("/bin/sh");
    expect(read).toHaveProperty("path");
  });
});
