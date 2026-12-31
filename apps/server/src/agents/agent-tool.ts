// A tool of Loom's own, as an agent gets it: defined here in no agent's terms, so
// that an adapter turns it into whatever its agent calls a tool. Loom's tools are
// in `src/tools`; a Session's agent gets a set of its own as it starts
// (`StartSpec.tools`), so a tool knows whose call it answers.

import {
  loomToolInputs,
  type LoomToolInput,
  type LoomToolName,
  type ToolPage,
} from "@loom/contract";
import type { z } from "zod";
import type { AgentImage } from "./agent.ts";
import { whatIsWrong } from "./wrong-input.ts";

/** What a tool tells the agent. */
export interface ToolAnswer {
  text: string;
  /** Pictures for the agent to look at, after the text. */
  images?: AgentImage[];
  /** The Pages it is about, for the chat's line of it. The agent isn't given these. */
  pages?: ToolPage[];
  /** How many a search found in all, for that line too. */
  found?: number;
}

export interface AgentTool {
  name: LoomToolName;
  /** Tells the agent what it does and when to use it. */
  description: string;
  input: z.ZodObject;
  /** It changes nothing, so calls of it may run side by side. */
  readOnly: boolean;
  /** It asks another website, so the permission mode decides about it, as about the agent's own search of the web. */
  asks?: true;
  /** Takes what `input` has checked. Throws `ToolRefusal` for what it won't do. */
  run(input: Record<string, unknown>): ToolAnswer | Promise<ToolAnswer>;
}

/** The tools of one Session's agent. */
export interface AgentTools {
  /** What the agent is told of them from the start. */
  instructions: string;
  tools: readonly AgentTool[];
}

/** What a tool won't do, in words for the agent. */
export class ToolRefusal extends Error {
  override name = "ToolRefusal";
}

/** Defines one of Loom's tools; its name and its input are the contract's. */
export function loomTool<Name extends LoomToolName>(
  name: Name,
  tool: Pick<AgentTool, "description" | "readOnly" | "asks"> & {
    run(input: LoomToolInput<Name>): ToolAnswer | Promise<ToolAnswer>;
  },
): AgentTool {
  return {
    ...tool,
    name,
    input: loomToolInputs[name],
    run: (input) => tool.run(input as LoomToolInput<Name>),
  };
}

/** One call, as every adapter makes it: checked, and answered whatever happens. */
export async function callTool(
  tool: Omit<AgentTool, "name" | "description"> & { name: string },
  input: unknown,
): Promise<ToolAnswer & { isError: boolean }> {
  const checked = tool.input.safeParse(input);
  if (!checked.success) {
    const wrong = whatIsWrong(checked.error, tool.input);
    const nothing = tool.readOnly ? "" : "Nothing was changed. ";
    return { text: `${nothing}This call isn't right:\n${wrong}`, isError: true };
  }
  try {
    return { ...(await tool.run(checked.data)), isError: false };
  } catch (error) {
    if (error instanceof ToolRefusal) return { text: error.message, isError: true };
    console.error(`[tools] ${tool.name}:`, error);
    return { text: "Loom couldn't do this. It isn't your call that is wrong.", isError: true };
  }
}
