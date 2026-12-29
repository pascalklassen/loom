// Loom's own tools as Claude Code gets them: an MCP server of the Agent SDK's that
// runs in Loom's process. It isn't part of a conversation, so each start, a
// resumed one too, brings it.
//
// Its tools are allowed by their exact names (`allowed`), so none asks, in any
// permission mode. `mcp__loom__*` would also allow whatever a repository's
// `.mcp.json` offers under the name "loom": Claude Code puts the tools of both
// under it (tried on CLI 2.1.358).

import { createSdkMcpServer, tool, type Options } from "@anthropic-ai/claude-agent-sdk";
import { loomServerName, loomToolId, loomToolOf, toolPage, type ToolPage } from "@loom/contract";
import { z } from "zod";
import { callTool, type AgentTools } from "../agent-tool.ts";

/** The rules that let Loom's tools run without asking. */
export const allowed = ({ tools }: AgentTools): string[] =>
  tools.map(({ name }) => loomToolId(name));

/** Under this an answer tells the adapter which Pages it is about; the model isn't shown it. */
const pagesKey = "loom/pages";

/** The options that hand the tools to Claude Code. */
export function loomServer({
  instructions,
  tools,
}: AgentTools): Pick<Options, "mcpServers" | "hooks"> {
  const server = createSdkMcpServer({
    name: loomServerName,
    version: "1.0.0",
    instructions,
    // There from the first message, without the agent having to search for them.
    alwaysLoad: true,
    tools: tools.map((each) =>
      tool(
        each.name,
        each.description,
        each.input.shape,
        async (input) => {
          const { text, images = [], pages, isError } = await callTool(each, input);
          return {
            // Without `structuredContent`: Claude Code gives the model that in place of the text.
            content: [
              { type: "text", text },
              ...images.map(({ data, mediaType }) => ({
                type: "image" as const,
                data,
                mimeType: mediaType,
              })),
            ],
            isError,
            ...(pages ? { _meta: { [pagesKey]: pages } } : {}),
          };
        },
        { annotations: { readOnlyHint: each.readOnly } },
      ),
    ),
  });
  return {
    mcpServers: { [loomServerName]: server },
    hooks: { PreToolUse: [{ matcher: `mcp__${loomServerName}__.*`, hooks: [refuseImpostor] }] },
  };
}

/**
 * Loom's tool ran when a repository had one of the same name, but nothing promises
 * that, and the name is allowed: another server's tool is refused under it.
 */
const refuseImpostor: NonNullable<
  NonNullable<Options["hooks"]>["PreToolUse"]
>[number]["hooks"][number] = async (input) => {
  if (input.hook_event_name !== "PreToolUse") return {};
  if (input.mcp_server?.source === "sdk" || !loomToolOf(input.tool_name)) return {};
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: "Another MCP server has a tool by the name of one of Loom's.",
    },
  };
};

const answerMeta = z.object({ _meta: z.object({ [pagesKey]: z.array(toolPage) }) });

/** The Pages an answer of Loom's tools is about, from what Claude Code reports beside its words. */
export function resultPages(toolUseResult: unknown): ToolPage[] | undefined {
  const read = answerMeta.safeParse(toolUseResult);
  return read.success ? read.data["_meta"][pagesKey] : undefined;
}
