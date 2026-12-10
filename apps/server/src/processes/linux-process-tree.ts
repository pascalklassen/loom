// The Linux ProcessTree: each tree's root is `loom-job`, a child subreaper
// (native/loom-job/src/linux.rs). Every process the command starts stays
// under it, even one that starts its own session. On SIGTERM, on the server's
// death, or when the command ends, it sends SIGTERM to all of them, and
// SIGKILL to what is left after the kill grace.

import { spawn } from "node:child_process";
import type { Readable } from "node:stream";
import { text } from "node:stream/consumers";
import { loomJobPath } from "./loom-job.ts";
import { TreeProcess, type ProcessTree, type SpawnSpec } from "./process-tree.ts";

/** How long the tree has, after SIGTERM, before SIGKILL. */
export const killGraceMs = 2000;

export function linuxProcessTree(
  options: { launcher?: string; killGraceMs?: number } = {},
): ProcessTree {
  const launcher = options.launcher ?? loomJobPath();
  const grace = options.killGraceMs ?? killGraceMs;
  return {
    spawn(spec: SpawnSpec): TreeProcess {
      // Not detached: loom-job watches its parent, the server, and blocks the
      // terminal's signals itself. fd 3 carries its start report.
      const child = spawn(
        launcher,
        [
          "--watch",
          String(process.pid),
          "--kill-grace-ms",
          String(grace),
          "--",
          spec.command,
          ...spec.args,
        ],
        { cwd: spec.cwd, env: spec.env, stdio: ["pipe", "pipe", "pipe", "pipe"] },
      );
      const report = child.stdio[3]
        ? text(child.stdio[3] as Readable).catch(() => "")
        : Promise.resolve("");
      return new TreeProcess(
        {
          child,
          endTree: () => {
            child.kill("SIGTERM");
          },
          // `ok` once the command started; otherwise why it didn't. Nothing at
          // all means loom-job itself was killed before it got that far.
          startFailure: async () => {
            const said = (await report).trim();
            return said === "" || said === "ok"
              ? null
              : Object.assign(new Error(`${spec.command}: ${said}`), { code: "LOOM_JOB_START" });
          },
        },
        spec.graceMs,
      );
    },
  };
}
