// The POSIX ProcessTree (plan step 6.6): the group gets SIGTERM, then SIGKILL
// for whatever ignores it. A background job of the root stays in its group,
// so it goes with the tree. (A grandchild that starts its own session leaves
// the group; that is the limit of process groups.)

import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { posixProcessTree } from "./posix-process-tree.ts";
import { cleanEnvironment } from "./process-tree.ts";

/** Whether `pid` runs: present in /proc and not a zombie waiting to be reaped. */
function isRunning(pid: number): boolean {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    return stat.slice(stat.lastIndexOf(")") + 2)[0] !== "Z";
  } catch {
    return false;
  }
}

async function eventually(check: () => boolean, ms = 3000): Promise<boolean> {
  for (const started = Date.now(); Date.now() - started < ms; await sleep(25)) {
    if (check()) return true;
  }
  return check();
}

describe.runIf(process.platform === "linux")("POSIX process tree", { timeout: 15_000 }, () => {
  let dir: string;
  let pidFile: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "loom-posix-tree-"));
    pidFile = join(dir, "job.pid");
  });
  afterEach(() => {
    if (existsSync(pidFile)) {
      try {
        process.kill(Number(readFileSync(pidFile, "utf8")), "SIGKILL");
      } catch {
        // Gone, as it should be.
      }
    }
    rmSync(dir, { recursive: true, force: true });
  });

  /** Starts `sh -c script` with $PIDFILE set; the script records its background job. */
  const start = (script: string, options: { graceMs?: number; killGraceMs?: number } = {}) =>
    posixProcessTree({ killGraceMs: options.killGraceMs ?? 300 }).spawn({
      command: "sh",
      args: ["-c", script],
      env: { ...cleanEnvironment(), PIDFILE: pidFile },
      ...(options.graceMs === undefined ? {} : { graceMs: options.graceMs }),
    });

  async function jobPid(): Promise<number> {
    expect(
      await eventually(() => existsSync(pidFile) && readFileSync(pidFile, "utf8") !== ""),
    ).toBe(true);
    return Number(readFileSync(pidFile, "utf8"));
  }

  test("terminate() ends the root's background job with SIGTERM", async () => {
    const root = start('sleep 60 & echo $! > "$PIDFILE"; wait');
    const pid = await jobPid();
    expect(isRunning(pid)).toBe(true);
    root.terminate();
    await root.exited;
    expect(root.killed).toBe(true);
    expect(await eventually(() => !isRunning(pid), 200)).toBe(true);
  });

  test("a member that ignores SIGTERM gets SIGKILL after the grace", async () => {
    // An ignored signal stays ignored across exec, so `sleep` ignores it too.
    const root = start('trap "" TERM; sleep 60 & echo $! > "$PIDFILE"; wait', {
      killGraceMs: 500,
    });
    const pid = await jobPid();
    root.terminate();
    await sleep(100);
    expect(isRunning(pid)).toBe(true);
    expect(await eventually(() => !isRunning(pid), 2000)).toBe(true);
    await root.exited;
  });

  test("a root that exits by itself takes its group along, and keeps its exit code", async () => {
    const root = start('sleep 60 & echo $! > "$PIDFILE"; exit 3');
    const [code] = (await once(root, "exit")) as [number | null];
    expect(code).toBe(3);
    const pid = Number(readFileSync(pidFile, "utf8"));
    expect(await eventually(() => !isRunning(pid))).toBe(true);
  });

  test("stop() lets a root that ends at stdin's end go by itself", async () => {
    const root = start("cat", { graceMs: 10_000 });
    const started = Date.now();
    await root.stop();
    expect(Date.now() - started).toBeLessThan(5000);
    expect(root.killed).toBe(false);
    expect(root.exitCode).toBe(0);
  });

  test("stop() ends a root that ignores stdin's end after the grace period", async () => {
    const root = start('sleep 60 & echo $! > "$PIDFILE"; wait', { graceMs: 200 });
    const pid = await jobPid();
    await root.stop();
    expect(root.killed).toBe(true);
    expect(await eventually(() => !isRunning(pid))).toBe(true);
  });
});
