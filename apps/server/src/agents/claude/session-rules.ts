// What the person allowed or denied "for this Session". Claude Code forgets a
// `session` rule when its process ends, and Loom closes an idle Session's
// process, so the rules are kept here and handed over again on resume. They
// live in memory only: nothing is written to disk, and a restart of Loom
// forgets them.

import type {
  Options,
  PermissionMode,
  PermissionRuleValue,
  PermissionUpdate,
} from "@anthropic-ai/claude-agent-sdk";

export class SessionRules {
  readonly #allowed = new Set<string>();
  readonly #folders = new Set<string>();
  readonly #deniedTools = new Set<string>();
  #mode: PermissionMode | undefined;

  /**
   * Allows what Claude Code suggested, all of it but only for this Session: it
   * suggests most rules for the repository's `.claude/settings.local.json`,
   * where every later session would find them. Returns the updates to answer
   * with. Without a suggestion, the whole tool is allowed.
   */
  allow(toolName: string, suggestions: readonly PermissionUpdate[] = []): PermissionUpdate[] {
    const suggested: readonly PermissionUpdate[] =
      suggestions.length > 0
        ? suggestions
        : [{ type: "addRules", rules: [{ toolName }], behavior: "allow", destination: "session" }];
    const updates = suggested.map((update): PermissionUpdate => ({
      ...update,
      destination: "session",
    }));
    for (const update of updates) {
      if (update.type === "addRules" && update.behavior === "allow") {
        for (const rule of update.rules) this.#allowed.add(ruleText(rule));
      } else if (update.type === "addDirectories") {
        for (const folder of update.directories) this.#folders.add(folder);
      } else if (update.type === "setMode") {
        this.#mode = update.mode;
      }
    }
    return updates;
  }

  deny(toolName: string): void {
    this.#deniedTools.add(toolName);
  }

  denies(toolName: string): boolean {
    return this.#deniedTools.has(toolName);
  }

  /** The person picked a permission mode, which replaces one allowed before. */
  modePicked(): void {
    this.#mode = undefined;
  }

  /**
   * The options that start Claude Code with these rules, in a Session whose
   * own mode is `mode`. They go in `settings`, not `allowedTools`: that joins
   * its rules with commas, so a rule for `echo "),Bash"` would allow every
   * command.
   */
  startOptions(mode: PermissionMode | undefined): Pick<Options, "permissionMode" | "settings"> {
    // An allowed mode widens asking. It never replaces a mode that asks less.
    const permissionMode = mode === undefined || mode === "default" ? (this.#mode ?? mode) : mode;
    const permissions = {
      ...(this.#allowed.size > 0 ? { allow: [...this.#allowed] } : {}),
      ...(this.#folders.size > 0 ? { additionalDirectories: [...this.#folders] } : {}),
    };
    return {
      ...(permissionMode ? { permissionMode } : {}),
      ...(Object.keys(permissions).length > 0 ? { settings: { permissions } } : {}),
    };
  }
}

/** A rule as settings write it: its content's `\`, `(` and `)` are escaped. */
function ruleText({ toolName, ruleContent }: PermissionRuleValue): string {
  return ruleContent === undefined
    ? toolName
    : `${toolName}(${ruleContent.replace(/[\\()]/g, "\\$&")})`;
}
