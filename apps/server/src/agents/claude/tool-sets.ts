// What Claude Code has in each of Loom's sets of tools. A set names what is in it,
// never what isn't, so that a tool a later Claude Code brings is left out until
// somebody adds it here. Tried on CLI 2.1.358, in every permission mode:
//
// - `tools` takes the other tools away, from subagents and hooks that ask a model
//   too. No rule or setting brings one back, and a resumed conversation is held to
//   the set it is resumed with.
// - Claude Code itself still opens a file that a message names with `@`, and a text
//   somebody else wrote may hold such a name. Denying Read and Edit ends that.
// - A skill the person starts with `/` runs the commands written in it. With no shell
//   to run them it gives up; told not to run them, it goes on without.
// - Settings, `.mcp.json` and CLAUDE.md of the folder, and of those above it, are left
//   out by asking for the person's own settings only.
//
// The hook is the second wall: it asks at each call whether the tool is in the set.
// The person's own hooks do run. They are commands the person wrote for each session
// of theirs, one may be there to refuse something, and no agent picks what they do.

import type { HookCallbackMatcher, Options, Settings } from "@anthropic-ai/claude-agent-sdk";
import type { ToolSet } from "@loom/contract";
import { UnknownToolSetError } from "../agent.ts";

interface Limits {
  /** Claude Code's own tools that are in the set. */
  tools: readonly string[];
  /** Whose MCP servers are, as Claude Code names where one comes from; `sdk` is Loom's. */
  servers: readonly string[];
  /**
   * Nothing of the person's runs beside it: no MCP server is started, and no hook, which
   * would be handed all that the agent reads.
   */
  alone?: true;
}

const limitsOf: Record<ToolSet, Limits | null> = {
  everything: null,
  "pages-and-web": {
    tools: [
      "WebFetch",
      "WebSearch",
      // It only asks the person.
      "AskUserQuestion",
      // It finds the tools of MCP servers, which aren't all told of from the start.
      "ToolSearch",
      "ListMcpResourcesTool",
      "ReadMcpResourceTool",
    ],
    // Not a repository's, nor one Claude Code brings itself, such as for the browser.
    servers: ["sdk", "user", "plugin", "claudeai", "managed", "enterprise"],
  },
  // It sees every Page, so nothing here may send anything out. A question goes to the
  // person and nowhere else.
  pages: { tools: ["AskUserQuestion"], servers: ["sdk"], alone: true },
};

/** Null for a set with nothing left out. Throws for one a newer Loom wrote down. */
function limitsIn(toolSet: ToolSet): Limits | null {
  if (!Object.hasOwn(limitsOf, toolSet)) throw new UnknownToolSetError();
  return limitsOf[toolSet];
}

/** The rules that hold in a set beside Loom's others; they belong in the same `permissions`. */
export function deniedIn(toolSet: ToolSet): string[] {
  return limitsIn(toolSet) ? ["Read", "Edit"] : [];
}

/** The settings of a set, but for its permissions. */
export function settingsOf(toolSet: ToolSet): Settings {
  const limits = limitsIn(toolSet);
  if (!limits) return {};
  return {
    disableSkillShellExecution: true,
    // It would be one memory for every such chat, whatever its Project.
    autoMemoryEnabled: false,
    // Loom's own hooks aren't among them.
    ...(limits.alone ? { disableAllHooks: true } : {}),
  };
}

/** The options that hold Claude Code to a set. */
export function toolSetOptions(
  toolSet: ToolSet,
): Pick<Options, "tools" | "settingSources" | "strictMcpConfig"> {
  const limits = limitsIn(toolSet);
  if (!limits) return {};
  return {
    tools: [...limits.tools],
    settingSources: ["user"],
    ...(limits.alone ? { strictMcpConfig: true } : {}),
  };
}

/** Refuses each call of a tool that isn't in the set, whatever let it through. */
export function toolSetHooks(toolSet: ToolSet): HookCallbackMatcher[] {
  const limits = limitsIn(toolSet);
  if (!limits) return [];
  return [
    {
      hooks: [
        async (input) => {
          if (input.hook_event_name !== "PreToolUse") return {};
          const inSet = input.mcp_server
            ? limits.servers.includes(input.mcp_server.source)
            : limits.tools.includes(input.tool_name);
          if (inSet) return {};
          return {
            hookSpecificOutput: {
              hookEventName: "PreToolUse",
              permissionDecision: "deny",
              permissionDecisionReason: "This chat doesn't have this tool.",
            },
          };
        },
      ],
    },
  ];
}
