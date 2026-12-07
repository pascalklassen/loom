// The Windows ProcessTree: each tree's root is `loom-job.exe`, which joins a
// kill-on-close Job Object before it starts the real command
// (native/loom-job/src/main.rs). Ending the launcher closes the job, and
// Windows ends every member, so the tree can't outlive it.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { TreeProcess, type ProcessTree, type SpawnSpec } from "./process-tree.ts";

/** loom-job's own exit codes (native/loom-job/src/main.rs). */
const launcherFailures = new Map([
  [0x4c4a_0001, "loom-job was started with bad arguments"],
  [0x4c4a_0002, "loom-job could not create its Job Object"],
  [0x4c4a_0003, "the command could not be started"],
]);

export function windowsProcessTree(launcher = loomJobPath()): ProcessTree {
  return {
    spawn(spec: SpawnSpec): TreeProcess {
      // A plain spawn, not detached: libuv's own kill-on-close job then ends
      // the launcher, and so the tree, if the server dies without a word.
      const child = spawn(
        launcher,
        ["--watch", String(process.pid), "--", spec.command, ...spec.args],
        { cwd: spec.cwd, env: spec.env, stdio: "pipe", windowsHide: true },
      );
      return new TreeProcess(
        {
          child,
          endTree: () => child.kill(),
          startFailure: (code) => {
            const why = code === null ? undefined : launcherFailures.get(code);
            return why
              ? Object.assign(new Error(`${spec.command}: ${why}`), { code: "LOOM_JOB_START" })
              : null;
          },
        },
        spec.graceMs,
      );
    },
  };
}

/** Next to the server bundle when built; where cargo leaves it in source runs. */
export function loomJobPath(): string {
  const candidates = [
    new URL("./loom-job.exe", import.meta.url),
    new URL("../../../../native/loom-job/target/release/loom-job.exe", import.meta.url),
  ].map((url) => fileURLToPath(url));
  const found = candidates.find((path) => existsSync(path));
  if (!found) {
    throw new Error(
      `loom-job.exe is missing (looked in ${candidates.join(", ")}). ` +
        "Build it with `cargo build --release` in native/loom-job.",
    );
  }
  return found;
}
