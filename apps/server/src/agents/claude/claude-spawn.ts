// The Agent SDK's `spawnClaudeCodeProcess` hook: Claude Code starts as the root
// of a process tree, so stopping a Session ends everything it started
// (docs/decisions/agent-processes.md).

import type { SpawnOptions } from "@anthropic-ai/claude-agent-sdk";
import type { ProcessTree, TreeProcess } from "../../processes/process-tree.ts";

/**
 * The hook for `tree`. Build the SDK's `env` option on `cleanEnvironment()`;
 * the SDK adds its own variables and hands the result here. The tree process
 * it returns is the SDK's `SpawnedProcess`.
 */
export function claudeSpawner(
  tree: ProcessTree,
  graceMs?: number,
): (options: SpawnOptions) => TreeProcess {
  return (options) => {
    const child = tree.spawn({
      command: options.command,
      args: options.args,
      env: options.env,
      ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
      ...(graceMs === undefined ? {} : { graceMs }),
    });
    // The SDK aborts this only after its own stdin-end grace; the tree then
    // waits out the rest of Loom's before it ends everything.
    options.signal?.addEventListener("abort", () => child.kill("SIGTERM"), { once: true });
    return child;
  };
}
