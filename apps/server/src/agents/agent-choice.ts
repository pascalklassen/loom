// Which agent the server runs Sessions with: Claude Code, found on PATH, or
// the fake agent for tests and end-to-end runs (`--agent fake`).

import { AgentStartError, type AgentAdapter } from "./agent.ts";
import { claudeAdapter, claudeAgentDefinition } from "./claude/claude-adapter.ts";
import { findClaudeExecutable } from "./claude/claude-cli.ts";
import { fakeAdapter } from "./fake/fake-adapter.ts";
import { systemProcessTree } from "../processes/system-process-tree.ts";

export const agentChoices = ["claude", "fake"] as const;
export type AgentChoice = (typeof agentChoices)[number];

export function createAgentAdapter(choice: AgentChoice): AgentAdapter {
  return choice === "fake" ? fakeAdapter() : claudeFromPath();
}

/** Claude Code as found on PATH when a Session starts, so installing it needs
 * no restart. */
function claudeFromPath(): AgentAdapter {
  let adapter: { executable: string; adapter: AgentAdapter } | undefined;
  const current = (): AgentAdapter => {
    const executable = findClaudeExecutable();
    if (!executable) {
      throw new AgentStartError(
        "Loom couldn't find Claude Code. Install it, or put `claude` on PATH, then try again.",
      );
    }
    if (adapter?.executable !== executable) {
      adapter = { executable, adapter: claudeAdapter({ executable, tree: systemProcessTree() }) };
    }
    return adapter.adapter;
  };
  return {
    definition: claudeAgentDefinition,
    start: async (spec, emit) => current().start(spec, emit),
    complete: async (spec) => current().complete(spec),
  };
}
