// The Linux ProcessTree (plan step 7.3): loom-job ends everything the command
// started, even a process that left the group or the session, and even when
// the server dies without a word.

import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { linuxProcessTree } from "./linux-process-tree.ts";
import { loomJobPath } from "./loom-job.ts";
import { cleanEnvironment, type TreeProcess } from "./process-tree.ts";

/** Whether `pid` runs: present in /proc and not a zombie waiting to be reaped. */
function isRunning(pid: number): boolean {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    return !"ZX".includes(stat.slice(stat.lastIndexOf(")") + 2)[0] ?? "");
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

const exitOf = async (root: TreeProcess) =>
  (await once(root, "exit")) as [number | null, NodeJS.Signals | null];

describe.runIf(process.platform === "linux")("Linux process tree", { timeout: 15_000 }, () => {
  let dir: string;
  /** A file the script writes one pid to. */
  let pidFile: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "loom-linux-tree-"));
    pidFile = join(dir, "left.pid");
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

  /** Starts `sh -c script` with $PIDFILE and $DIR set. */
  const start = (script: string, options: { graceMs?: number; killGraceMs?: number } = {}) =>
    linuxProcessTree({ killGraceMs: options.killGraceMs ?? 300 }).spawn({
      command: "sh",
      args: ["-c", script],
      env: { ...cleanEnvironment(), PIDFILE: pidFile, DIR: dir },
      ...(options.graceMs === undefined ? {} : { graceMs: options.graceMs }),
    });

  async function leftPid(): Promise<number> {
    expect(
      await eventually(() => existsSync(pidFile) && readFileSync(pidFile, "utf8").trim() !== ""),
    ).toBe(true);
    return Number(readFileSync(pidFile, "utf8"));
  }

  test("pipes stdio through and passes the command's exit code on", async () => {
    const root = start('read line; echo "got $line"; exit 3');
    const output = text(root.stdout);
    root.stdin.end("hello\n");
    const [code] = await exitOf(root);
    expect(code).toBe(3);
    expect(await output).toBe("got hello\n");
    expect(root.killed).toBe(false);
  });

  test("a command that can't start is an error, but one that exits 127 itself is an exit", async () => {
    const missing = linuxProcessTree().spawn({
      command: join(dir, "no-such-command"),
      args: [],
      env: cleanEnvironment(),
    });
    const [error] = (await once(missing, "error")) as [Error & { code?: string }];
    expect(error.code).toBe("LOOM_JOB_START");
    expect(error.message).toContain("no-such-command");

    const [code] = await exitOf(start("exit 127"));
    expect(code).toBe(127);
  });

  test("terminate() ends a grandchild that started its own session", async () => {
    const root = start('setsid sleep 60 & echo $! > "$PIDFILE"; wait');
    const pid = await leftPid();
    root.terminate();
    const [code, signal] = await exitOf(root);
    expect([code, signal]).toEqual([null, "SIGTERM"]);
    expect(root.killed).toBe(true);
    expect(isRunning(pid)).toBe(false);
  });

  test("terminate() ends a double-forked orphan", async () => {
    // The subshell exits at once, so `sleep` is orphaned, and comes back to loom-job.
    const root = start('( sleep 60 & echo $! > "$PIDFILE" ) ; sleep 60');
    const pid = await leftPid();
    root.terminate();
    await root.exited;
    expect(isRunning(pid)).toBe(false);
  });

  test("a command that ends by itself takes what it left behind, and keeps its exit code", async () => {
    const root = start('setsid sleep 60 & echo $! > "$PIDFILE"; exit 4');
    const [code] = await exitOf(root);
    expect(code).toBe(4);
    expect(isRunning(Number(readFileSync(pidFile, "utf8")))).toBe(false);
  });

  test("a process that traps SIGTERM gets the grace to finish", async () => {
    const done = join(dir, "done");
    const root = start(`trap 'sleep 0.2; echo bye > "${done}"; exit 0' TERM; sleep 60 & wait`, {
      killGraceMs: 3000,
    });
    await sleep(200);
    root.terminate();
    await root.exited;
    expect(readFileSync(done, "utf8")).toBe("bye\n");
  });

  test("a process that ignores SIGTERM gets SIGKILL after the grace", async () => {
    // An ignored signal stays ignored across exec, so `sleep` ignores it too.
    const root = start('trap "" TERM; sleep 60 & echo $! > "$PIDFILE"; wait', {
      killGraceMs: 500,
    });
    const pid = await leftPid();
    const started = Date.now();
    root.terminate();
    await root.exited;
    expect(Date.now() - started).toBeGreaterThanOrEqual(400);
    expect(isRunning(pid)).toBe(false);
  });

  test("stop() lets a root that ends at stdin's end go by itself", async () => {
    const root = start("cat", { graceMs: 10_000 });
    const started = Date.now();
    await root.stop();
    expect(Date.now() - started).toBeLessThan(5000);
    expect(root.killed).toBe(false);
    expect(root.exitCode).toBe(0);
  });

  test("when the server is killed, nothing it started is left", async () => {
    // A stand-in server: starts loom-job as the real one does, then waits.
    const server = spawn(
      process.execPath,
      [
        "-e",
        `require("node:child_process").spawn(process.argv[1], ["--watch", String(process.pid),
           "--kill-grace-ms", "300", "--", "sh", "-c", process.argv[2]], { stdio: "ignore" });
         setInterval(() => {}, 1000);`,
        loomJobPath(),
        'setsid sleep 60 & echo $! > "$PIDFILE"; wait',
      ],
      { env: { ...cleanEnvironment(), PIDFILE: pidFile }, stdio: "ignore" },
    );
    const pid = await leftPid();
    expect(isRunning(pid)).toBe(true);
    server.kill("SIGKILL");
    expect(await eventually(() => !isRunning(pid), 3000)).toBe(true);
  });
});
