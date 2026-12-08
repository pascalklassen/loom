// The POSIX ProcessTree (docs/decisions/agent-processes.md): each tree is a
// process group led by its root. Ending the tree sends SIGTERM to the whole
// group, so Claude Code and the tools it started can clean up, and SIGKILL to
// whatever is left after a short grace. Plan step 6.6 built this for the
// Docker image; phase 7 carries it to macOS.
//
// Unlike a Windows Job Object, a process group does not die with the server.
// In the Docker image the container's init ends everything with it.

import { spawn } from "node:child_process";
import { TreeProcess, type ProcessTree, type SpawnSpec } from "./process-tree.ts";

/** How long a group has, after SIGTERM, before SIGKILL. */
export const groupKillGraceMs = 2000;

export function posixProcessTree(options: { killGraceMs?: number } = {}): ProcessTree {
  const killGraceMs = options.killGraceMs ?? groupKillGraceMs;
  return {
    spawn(spec: SpawnSpec): TreeProcess {
      const child = spawn(spec.command, spec.args, {
        cwd: spec.cwd,
        env: spec.env,
        stdio: "pipe",
        // A new process group, led by the child.
        detached: true,
      });
      let ending = false;
      return new TreeProcess(
        {
          child,
          endTree: () => {
            const pid = child.pid;
            if (pid === undefined || ending) return;
            ending = true;
            if (!signalGroup(pid, "SIGTERM")) return;
            // Unreferenced: a server shutting down doesn't wait for it.
            setTimeout(() => signalGroup(pid, "SIGKILL"), killGraceMs).unref();
          },
          startFailure: () => null,
        },
        spec.graceMs,
      );
    },
  };
}

/** Signals every process in the group; false when the group is already gone. */
function signalGroup(pid: number, signal: NodeJS.Signals): boolean {
  try {
    process.kill(-pid, signal);
    return true;
  } catch {
    return false;
  }
}
