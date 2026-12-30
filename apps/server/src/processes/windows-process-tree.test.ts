import { spawn } from "node:child_process";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { isRunning, treeFixture, type TreeFixture } from "../testing/process-fixtures.ts";
import { cleanEnvironment, TreeProcess, type ProcessTree } from "./process-tree.ts";
import { windowsProcessTree } from "./windows-process-tree.ts";

// Each test starts Node twice (a root and a grandchild), which takes seconds
// when the rest of the suite keeps the machine busy.
describe.runIf(process.platform === "win32")("Windows process tree", { timeout: 15_000 }, () => {
  // Made in a hook, since a skipped describe still runs its body.
  let tree: ProcessTree;
  let fixture: TreeFixture;
  beforeEach(async () => {
    tree ??= windowsProcessTree();
    fixture = await treeFixture();
  });
  afterEach(() => {
    fixture.dispose();
  });

  const start = (behaviour: Parameters<TreeFixture["rootArgs"]>[0], graceMs?: number) =>
    tree.spawn({
      command: process.execPath,
      args: fixture.rootArgs(behaviour),
      env: cleanEnvironment(),
      ...(graceMs === undefined ? {} : { graceMs }),
    });

  test("pipes stdio through and reports the root's exit", async () => {
    const root = start("echo");
    const output = text(root.stdout);
    root.stdin.end("hello\n");
    const [code] = (await once(root, "exit")) as [number | null];
    expect(code).toBe(0);
    expect(await output).toBe("hello\n");
    expect(root.exitCode).toBe(0);
    expect(root.killed).toBe(false);
  });

  test("passes the root's exit code on", async () => {
    const root = start("exit");
    const [code] = (await once(root, "exit")) as [number | null];
    expect(code).toBe(3);
  });

  test("terminate() ends a detached grandchild", async () => {
    const root = start("linger");
    const pid = await fixture.grandchildPid();
    expect(await isRunning(pid)).toBe(true);
    root.terminate();
    await root.exited;
    expect(root.killed).toBe(true);
    expect(await isRunning(pid)).toBe(false);
  });

  test("stop() lets a root that exits at stdin's end go by itself", async () => {
    const root = start("echo", 10_000);
    const pid = await fixture.grandchildPid();
    const started = Date.now();
    await root.stop();
    expect(Date.now() - started).toBeLessThan(5000);
    expect(root.killed).toBe(false);
    expect(root.exitCode).toBe(0);
    // The grandchild it left behind goes with it.
    expect(await isRunning(pid)).toBe(false);
  });

  test("stop() ends a root that ignores stdin's end after the grace period", async () => {
    const root = start("linger", 300);
    const pid = await fixture.grandchildPid();
    await root.stop();
    expect(root.killed).toBe(true);
    expect(await isRunning(pid)).toBe(false);
  });

  test("kill() as the Agent SDK calls it stops with the grace period", async () => {
    const root: TreeProcess = start("linger", 300);
    const pid = await fixture.grandchildPid();
    expect(root.kill("SIGTERM")).toBe(true);
    await root.exited;
    expect(await isRunning(pid)).toBe(false);
  });

  test("a root that exits by itself leaves no grandchild behind", async () => {
    const root = start("exit");
    const pid = await fixture.grandchildPid();
    await root.exited;
    expect(await isRunning(pid)).toBe(false);
  });

  test("a command that can't start reports an error", async () => {
    const root = tree.spawn({ command: "loom-no-such-command", args: [], env: cleanEnvironment() });
    const [error] = (await once(root, "error")) as [Error];
    expect(error.message).toMatch(/could not be started/);
  });

  test("a folder that is gone is reported the same way", async () => {
    const root = tree.spawn({
      command: process.execPath,
      args: ["--version"],
      cwd: join(tmpdir(), "loom-no-such-folder"),
      env: cleanEnvironment(),
    });
    const [error] = (await once(root, "error")) as [NodeJS.ErrnoException];
    expect(error.code).toBe("ENOENT");
    await root.exited;
  });
});

test("a root that never started is one error: its pipes, which Windows never opened, end quietly", async () => {
  const child = spawn("loom-no-such-command", { stdio: "pipe" });
  // As Node does on Windows.
  const unopened = new Error("read ENOTCONN");
  child.stdout.destroy(unopened);
  child.stderr.destroy(unopened);
  const root = new TreeProcess({ child, endTree: () => {}, startFailure: () => null });
  const closed = Promise.all(
    [root.stdout, root.stderr].map((pipe) => new Promise((resolve) => pipe.on("close", resolve))),
  );
  const [error] = (await once(root, "error")) as [NodeJS.ErrnoException];
  expect(error.code).toBe("ENOENT");
  await closed;
});

test("cleanEnvironment drops a parent session's markers and keeps the user's setup", () => {
  const clean = cleanEnvironment({
    PATH: "C:\\bin",
    ANTHROPIC_API_KEY: "key",
    CLAUDE_CONFIG_DIR: "C:\\claude",
    CLAUDE_CODE_USE_BEDROCK: "1",
    CLAUDECODE: "1",
    CLAUDE_CODE_SESSION_ID: "abc",
    CLAUDE_CODE_ENTRYPOINT: "cli",
    ORCA_AGENT_SESSION_ID: "x",
    ELECTRON_RUN_AS_NODE: "1",
  });
  expect(clean).toEqual({
    PATH: "C:\\bin",
    ANTHROPIC_API_KEY: "key",
    CLAUDE_CONFIG_DIR: "C:\\claude",
    CLAUDE_CODE_USE_BEDROCK: "1",
  });
});
