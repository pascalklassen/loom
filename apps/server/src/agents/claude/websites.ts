// Asking before a website in a Session whose agent has the web but opens no files.
//
// Claude Code opens the documentation sites of a list of its own (docs.python.org is
// one) without asking, in every permission mode, and an address can carry words out.
// So a hook says to ask in the modes that ask. Tried on CLI 2.1.358: that wins over
// the rules that allow a website, and the CLI then suggests none. So the hook leaves
// alone what a rule allows, and Loom suggests the rule itself (`websiteRule`).

import {
  resolveSettings,
  type HookCallbackMatcher,
  type PermissionMode,
  type PermissionRuleValue,
} from "@anthropic-ai/claude-agent-sdk";
import { ruleText } from "./session-rules.ts";

const toolName = "WebFetch";

/** Claude Code's modes that ask before a website; `auto` and full access don't. */
const askingModes: readonly string[] = [
  "default",
  "acceptEdits",
  "plan",
] satisfies PermissionMode[];

/**
 * The rule that allows the website a call visits, and no other. Null when its address
 * names none, so that nothing can be allowed for longer than the call; undefined for
 * another tool.
 */
export function websiteRule(name: string, input: unknown): PermissionRuleValue | null | undefined {
  if (name !== toolName) return undefined;
  const { url } = (input ?? {}) as { url?: unknown };
  const host = typeof url === "string" ? URL.parse(url)?.hostname : undefined;
  return host ? { toolName, ruleContent: `domain:${host}` } : null;
}

/** Says to ask before each website that neither the Session's rules (`allows`) nor the person's allow. */
export function websiteHook(
  cwd: string,
  allows: (rule: PermissionRuleValue) => boolean,
): HookCallbackMatcher {
  return {
    matcher: toolName,
    hooks: [
      async (input) => {
        if (input.hook_event_name !== "PreToolUse") return {};
        if (!askingModes.includes(input.permission_mode ?? "default")) return {};
        const rule = websiteRule(input.tool_name, input.tool_input);
        if (rule === undefined) return {};
        if (rule && (allows(rule) || (await personAllows(cwd, rule)))) return {};
        return {
          hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask" },
        };
      },
    ],
  };
}

/**
 * Whether the person's own settings allow it, by this rule or the whole tool. Read at
 * each visit, as the CLI follows them while it runs. Settings that can't be read allow
 * nothing: asking once too often is the lesser harm.
 */
async function personAllows(cwd: string, rule: PermissionRuleValue): Promise<boolean> {
  try {
    const { effective } = await resolveSettings({ cwd, settingSources: ["user"] });
    const allow = effective.permissions?.allow ?? [];
    return allow.includes(rule.toolName) || allow.includes(ruleText(rule));
  } catch (error) {
    console.error("[claude] The person's rules couldn't be read:", error);
    return false;
  }
}
