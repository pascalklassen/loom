// Which agent the server runs Sessions with: Claude Code, found on PATH, or
// the fake agent for tests and end-to-end runs (`--agent fake`).

import { AgentStartError, type AgentAdapter, type OffLimits } from "./agent.ts";
import { claudeAdapter, claudeAgentDefinition } from "./claude/claude-adapter.ts";
import { findClaudeExecutable } from "./claude/claude-cli.ts";
import { fakeAdapter } from "./fake/fake-adapter.ts";
import { systemProcessTree } from "../processes/system-process-tree.ts";

export const agentChoices = ["claude", "fake"] as const;
export type AgentChoice = (typeof agentChoices)[number];

/**
 * `offLimits` names what no agent may open, and `emptyFolder` where those run that open
 * no files, whose conversations no agent may open either; the fake one opens nothing.
 */
export function createAgentAdapter(
  choice: AgentChoice,
  closed: { offLimits: () => readonly OffLimits[]; emptyFolder: string },
): AgentAdapter {
  return choice === "fake" ? fakeAdapter() : claudeFromPath(closed);
}

/** Claude Code as found on PATH when a Session starts, so installing it needs
 * no restart. */
function claudeFromPath(closed: Parameters<typeof createAgentAdapter>[1]): AgentAdapter {
  let adapter: { executable: string; adapter: AgentAdapter } | undefined;
  const current = (): AgentAdapter => {
    const executable = findClaudeExecutable();
    if (!executable) {
      throw new AgentStartError(
        "Loom couldn't find Claude Code. Install it, or put `claude` on PATH, then try again.",
      );
    }
    if (adapter?.executable !== executable) {
      adapter = {
        executable,
        adapter: claudeAdapter({ executable, tree: systemProcessTree(), ...closed }),
      };
    }
    return adapter.adapter;
  };
  return {
    definition: claudeAgentDefinition,
    start: async (spec, emit) => current().start(spec, emit),
    complete: async (spec) => current().complete(spec),
  };
}
