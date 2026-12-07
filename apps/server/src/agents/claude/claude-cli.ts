// The user's installed Claude Code CLI: where it is, and whether it is new
// enough (docs/decisions/agent-processes.md, "Minimum CLI").

import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";
import { text } from "node:stream/consumers";
import { AgentStartError } from "../agent.ts";
import { cleanEnvironment, type ProcessTree } from "../../processes/process-tree.ts";

/** The oldest CLI the pinned Agent SDK can drive: it sends MCP servers in its
 * initialize request, which older CLIs can't read. */
export const minimumClaudeVersion = "2.1.326";

/** `claude` on PATH, or null. */
export function findClaudeExecutable(env: NodeJS.ProcessEnv = process.env): string | null {
  const names =
    process.platform === "win32"
      ? (env.PATHEXT ?? ".EXE;.CMD").split(";").map((ext) => `claude${ext.toLowerCase()}`)
      : ["claude"];
  const pathKey = Object.keys(env).find((key) => key.toUpperCase() === "PATH") ?? "PATH";
  for (const dir of (env[pathKey] ?? "").split(delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      const candidate = join(dir, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

/** The command that runs `executable`: Node for a script, as the SDK does. */
export function claudeCommand(executable: string): { command: string; args: string[] } {
  return /\.m?js$/i.test(executable)
    ? { command: process.execPath, args: [executable] }
    : { command: executable, args: [] };
}

const versionParts = (version: string) => version.split(".").map((part) => Number(part));

/** Negative when `a` is older than `b`. */
export function compareVersions(a: string, b: string): number {
  const [left, right] = [versionParts(a), versionParts(b)];
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** Runs `claude --version`; throws `AgentStartError` when the CLI is missing,
 * unreadable, or older than `minimumClaudeVersion`. Returns the version. */
export async function checkClaudeVersion(
  executable: string,
  tree: ProcessTree,
  env: Record<string, string> = {},
): Promise<string> {
  const { command, args } = claudeCommand(executable);
  const child = tree.spawn({
    command,
    args: [...args, "--version"],
    env: { ...cleanEnvironment(), ...env },
    graceMs: 0,
  });
  child.stdin.end();
  const output = text(child.stdout);
  const failed = new Promise<never>((_, reject) => {
    child.once("error", () =>
      reject(new AgentStartError(`Claude Code could not be started from ${executable}.`)),
    );
  });
  const timer = setTimeout(() => child.terminate(), 15_000);
  try {
    await Promise.race([child.exited, failed]);
    const version = /\d+\.\d+\.\d+/.exec(await output)?.[0];
    if (!version) {
      throw new AgentStartError(`${executable} --version did not print a Claude Code version.`);
    }
    if (compareVersions(version, minimumClaudeVersion) < 0) {
      throw new AgentStartError(
        `Claude Code ${version} is too old: Loom needs ${minimumClaudeVersion} or newer. ` +
          "Update it with `claude update`.",
      );
    }
    return version;
  } finally {
    clearTimeout(timer);
  }
}
