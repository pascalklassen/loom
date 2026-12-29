// The permission rules a Session's Claude Code starts with: Loom's own files,
// which no agent opens, and what the person allowed or denied "for this Session". Claude Code forgets a
// `session` rule when its process ends, and Loom closes an idle Session's
// process, so the rules are kept here and handed over again on resume. They
// live in memory only: nothing is written to disk, and a restart of Loom
// forgets them.

import { basename, dirname, join } from "node:path";
import type {
  Options,
  PermissionMode,
  PermissionRuleValue,
  PermissionUpdate,
  Settings,
} from "@anthropic-ai/claude-agent-sdk";
import type { ToolSet } from "@loom/contract";
import type { OffLimits } from "../agent.ts";
import { pathKey } from "../../paths.ts";
import { deniedIn, settingsOf } from "./tool-sets.ts";

export class SessionRules {
  readonly #allowed = new Set<string>();
  readonly #folders = new Set<string>();
  readonly #commands = new Set<string>();
  readonly #deniedTools = new Set<string>();
  #mode: PermissionMode | undefined;

  /**
   * Allows what Claude Code suggested, all of it but only for this Session: it
   * suggests most rules for the repository's `.claude/settings.local.json`,
   * where every later session would find them. Returns the updates to answer
   * with. Without a suggestion, a shell command alone is allowed, exactly as it
   * is, and any other tool as a whole.
   */
  allow(
    toolName: string,
    input: Record<string, unknown>,
    suggestions: readonly PermissionUpdate[] = [],
  ): PermissionUpdate[] {
    if (allowsOnlyTheCommand(input, suggestions)) {
      this.#commands.add(commandKey(toolName, input));
      return [];
    }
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

  /**
   * Whether the person allowed this very command. Claude Code goes on asking
   * for it, and Loom answers: a rule with the command as its content would
   * read a `*` in it as "anything".
   */
  allows(toolName: string, input: Record<string, unknown>): boolean {
    return this.#commands.has(commandKey(toolName, input));
  }

  /**
   * Whether the person allowed the whole tool. Claude Code goes on asking where a
   * rule in their settings says to ask, which wins over one that allows.
   */
  allowsTool(toolName: string): boolean {
    return this.#allowed.has(toolName);
  }

  /** Whether the person allowed what a rule allows, by that rule or the whole tool. */
  allowsRule(rule: PermissionRuleValue): boolean {
    return this.allowsTool(rule.toolName) || this.#allowed.has(ruleText(rule));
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

  /** These rules as settings hold them, with `offLimits` closed and what `allowed` names allowed. */
  permissions(
    toolSet: ToolSet,
    offLimits: readonly OffLimits[],
    allowed: readonly string[],
  ): NonNullable<Settings["permissions"]> {
    const deny = [...deniedIn(toolSet), ...denyRules(offLimits)];
    const allow = [...allowed, ...this.#allowed];
    return {
      ...(allow.length > 0 ? { allow } : {}),
      ...(deny.length > 0 ? { deny } : {}),
      ...(this.#folders.size > 0 ? { additionalDirectories: [...this.#folders] } : {}),
    };
  }

  /**
   * The options that start Claude Code with these rules, in a Session whose
   * own mode is `mode` and whose tools are `toolSet`, `offLimits` closed to it and
   * the rules in `allowed` added. They go in `settings`, not `allowedTools`: that joins
   * its rules with commas, so a rule for `echo "),Bash"` would allow every
   * command.
   */
  startOptions(
    mode: PermissionMode | undefined,
    toolSet: ToolSet,
    offLimits: readonly OffLimits[],
    allowed: readonly string[],
  ): Pick<Options, "permissionMode" | "settings"> {
    // An allowed mode widens asking. It never replaces a mode that asks less.
    const permissionMode = mode === undefined || mode === "default" ? (this.#mode ?? mode) : mode;
    const settings: Settings = settingsOf(toolSet);
    const permissions = this.permissions(toolSet, offLimits, allowed);
    if (Object.keys(permissions).length > 0) settings.permissions = permissions;
    return {
      ...(permissionMode ? { permissionMode } : {}),
      ...(Object.keys(settings).length > 0 ? { settings } : {}),
    };
  }
}

/**
 * Closes files to Claude Code's file tools and to the shell commands it
 * recognises, such as `cat`; a deny rule holds in every permission mode.
 * Tried on CLI 2.1.358: signs of a pattern in a folder's name (`[`, `*`) have
 * to go, and `?` stands for any sign. A `\\` before a `{`, which is none,
 * keeps the rule from matching.
 */
function denyRules(offLimits: readonly OffLimits[]): string[] {
  return offLimits.flatMap(({ folder, files }) =>
    files.flatMap((file) => {
      const ruleContent = inFolder(folder, file);
      // Read alone would leave NotebookEdit out.
      return ["Read", "Edit"].map((toolName) => ruleText({ toolName, ruleContent }));
    }),
  );
}

/**
 * The same, but for the folder `open`, which `offLimits` closes with all beside it
 * (`<folder of folders>/**`). A deny rule beats every rule that allows, so what lies
 * beside it is named instead, what isn't there yet too: the folders whose name differs
 * in the first letter, in the second, and so on. Tried on CLI 2.1.358, which doesn't
 * know `[!a]`. Their names are Sessions' ids: digits, small letters and dashes.
 */
export function leavingOpen(
  offLimits: readonly OffLimits[],
  open: string | undefined,
): readonly OffLimits[] {
  if (open === undefined) return offLimits;
  const beside = [...basename(open)].map((letter, at, name) => {
    const others = [..."0123456789abcdefghijklmnopqrstuvwxyz"].filter((each) => each !== letter);
    return `${name.slice(0, at).join("")}[${others.join("")}]*`;
  });
  return offLimits.map(({ folder, files }) => ({
    folder,
    files: files.flatMap((file) => {
      const all = basename(dirname(open));
      const holdsIt = file === `${all}/**` && pathKey(join(folder, all)) === pathKey(dirname(open));
      return holdsIt ? beside.map((name) => `${all}/${name}/**`) : [file];
    }),
  }));
}

/** `//` starts an absolute path. */
const inFolder = (folder: string, files: string): string =>
  `/${posixPath(folder).replace(/[\\*?[\]]/g, "?")}/${files}`;

/** Lets Claude Code read what is in a folder without asking. */
export const readRule = (folder: string): string =>
  ruleText({ toolName: "Read", ruleContent: inFolder(folder, "**") });

/** `C:\\Users\\Kim` as Claude Code matches it: `/c/Users/Kim`. */
function posixPath(path: string): string {
  if (process.platform !== "win32") return path;
  return path
    .replaceAll("\\", "/")
    .replace(/^([A-Za-z]):/, (_, drive: string) => `/${drive.toLowerCase()}`);
}

/** Whether "for this Session" can allow no more than the shell command a call runs. */
export function allowsOnlyTheCommand(
  input: Record<string, unknown>,
  suggestions: readonly PermissionUpdate[] = [],
): boolean {
  return suggestions.length === 0 && typeof input.command === "string";
}

/** A shell command as it was allowed: in the sandbox or out of it. */
function commandKey(toolName: string, input: Record<string, unknown>): string {
  return JSON.stringify([toolName, input.command, input.dangerouslyDisableSandbox === true]);
}

/** A rule as settings write it: its content's `\`, `(` and `)` are escaped. */
export function ruleText({ toolName, ruleContent }: PermissionRuleValue): string {
  return ruleContent === undefined
    ? toolName
    : `${toolName}(${ruleContent.replace(/[\\()]/g, "\\$&")})`;
}
