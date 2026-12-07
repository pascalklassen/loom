// Fixtures for process-tree tests: a root process that starts a detached
// grandchild, which records its pid, and a way to ask Windows whether a pid
// is still running.

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { writeFileAtomic } from "../atomic-file.ts";

/** What the root does after it has started its grandchild. */
export type RootBehaviour =
  /** Copies stdin to stdout and exits at stdin's end. */
  | "echo"
  /** Ignores stdin's end and runs until it is killed. */
  | "linger"
  /** Exits with code 3 once the grandchild is running. */
  | "exit";

const rootScript = `
const { spawn } = require("node:child_process");
// From the arguments, or, when something else picks them (the Agent SDK), the
// environment.
const pidFile = process.env.LOOM_TREE_PID_FILE ?? process.argv[2];
const behaviour = process.env.LOOM_TREE_BEHAVIOUR ?? process.argv[3];
// Detached, and left behind: what a background task looks like.
spawn(process.execPath, [require("node:path").join(__dirname, "grandchild.cjs"), pidFile], {
  detached: true,
  stdio: "ignore",
}).unref();
if (behaviour === "exit") {
  // Once the grandchild is surely running, so its fate is the tree's.
  setInterval(() => {
    if (require("node:fs").existsSync(pidFile)) process.exit(3);
  }, 20);
}
if (behaviour === "echo") process.stdin.pipe(process.stdout);
if (behaviour === "linger") {
  process.stdin.resume();
  setInterval(() => {}, 1000);
}
`;

const grandchildScript = `
require("node:fs").writeFileSync(process.argv[2], String(process.pid));
setInterval(() => {}, 1000);
`;

export interface TreeFixture {
  /** Arguments for `process.execPath` that start the root. */
  rootArgs(behaviour: RootBehaviour): string[];
  /** The root script, for a caller that sets its own arguments. */
  rootScript: string;
  /** The environment that tells `rootScript` what to do in place of its arguments. */
  rootEnv(behaviour: RootBehaviour): Record<string, string>;
  /** The grandchild's pid, once it has started. */
  grandchildPid(): Promise<number>;
  /** Kills a grandchild a failing test left behind, and removes the files. */
  dispose(): void;
}

export async function treeFixture(): Promise<TreeFixture> {
  const dir = mkdtempSync(join(tmpdir(), "loom-tree-"));
  await writeFileAtomic(join(dir, "root.js"), rootScript);
  await writeFileAtomic(join(dir, "grandchild.cjs"), grandchildScript);
  const pidFile = join(dir, "grandchild.pid");
  return {
    rootArgs: (behaviour) => [join(dir, "root.js"), pidFile, behaviour],
    rootScript: join(dir, "root.js"),
    rootEnv: (behaviour) => ({ LOOM_TREE_PID_FILE: pidFile, LOOM_TREE_BEHAVIOUR: behaviour }),
    async grandchildPid() {
      for (let tries = 0; tries < 100; tries++) {
        if (existsSync(pidFile)) {
          const text = readFileSync(pidFile, "utf8");
          if (text) return Number(text);
        }
        await sleep(50);
      }
      throw new Error("The grandchild never started.");
    },
    dispose() {
      if (existsSync(pidFile)) {
        try {
          process.kill(Number(readFileSync(pidFile, "utf8")));
        } catch {
          // Gone, as it should be.
        }
      }
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Whether `tasklist` lists the pid. Windows ends a job's members promptly but
 * not instantly, so a pid that is going away is given a moment. */
export async function isRunning(pid: number): Promise<boolean> {
  for (let tries = 0; tries < 20; tries++) {
    const listed = execFileSync("tasklist", ["/FI", `PID eq ${pid}`, "/NH", "/FO", "CSV"], {
      encoding: "utf8",
      windowsHide: true,
    }).includes(`"${pid}"`);
    if (!listed) return false;
    await sleep(50);
  }
  return true;
}
