// The POSIX ProcessTree: each tree is a process group led by its root. Plan
// phase 8 hardens it for macOS and Linux; until then it keeps the git runner
// working off Windows.

import { spawn } from "node:child_process";
import { TreeProcess, type ProcessTree, type SpawnSpec } from "./process-tree.ts";

export function posixProcessTree(): ProcessTree {
  return {
    spawn(spec: SpawnSpec): TreeProcess {
      const child = spawn(spec.command, spec.args, {
        cwd: spec.cwd,
        env: spec.env,
        stdio: "pipe",
        // A new process group, led by the child.
        detached: true,
      });
      return new TreeProcess(
        {
          child,
          endTree: () => {
            if (child.pid === undefined) return;
            try {
              process.kill(-child.pid, "SIGKILL");
            } catch {
              // The group is already gone.
            }
          },
          startFailure: () => null,
        },
        spec.graceMs,
      );
    },
  };
}
