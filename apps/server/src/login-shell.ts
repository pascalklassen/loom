// The PATH an app opened from the Linux desktop's menu lacks. The desktop
// session's PATH is not the one the person's shell builds, so a `claude` in
// ~/.local/bin or under nvm isn't found. At start on Linux, the server asks the
// login shell for its PATH once, and children get that PATH, then any of the
// server's own entries it lacks, so nothing that worked before is lost.

import { userInfo } from "node:os";
import { delimiter } from "node:path";
import { inFigures, t } from "@loom/language";
import { runHostCommand, type HostResult } from "./doctor/host-command.ts";

/** Where the PATH children get came from, for the Doctor. */
export type PathSource =
  | { from: "login-shell"; shell: string }
  /** The server's own: not Linux, or the shell couldn't say (`why`). */
  | { from: "own"; why: (() => string) | null };

/** How long the login shell has to print its environment. */
export const loginShellTimeoutMs = 10_000;

const marker = "__LOOM_SHELL_ENV__";
// `env`, not `$PATH`: fish keeps PATH as a list, and every shell runs `env`.
const script = `echo ${marker}; env; echo ${marker}`;

type Run = (
  command: string,
  args: readonly string[],
  options: { timeoutMs: number },
) => Promise<HostResult>;

/** The person's login shell: $SHELL, else the one their account names. */
export function loginShell(env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.SHELL) return env.SHELL;
  try {
    return userInfo().shell || null;
  } catch {
    return null;
  }
}

/** PATH from `env` output between the markers; rc files may print around it. */
export function pathFromShellOutput(stdout: string): string | null {
  const lines = stdout.split("\n").map((line) => line.replace(/\r$/, ""));
  const start = lines.indexOf(marker);
  const end = lines.indexOf(marker, start + 1);
  if (start === -1 || end === -1) return null;
  const line = lines.slice(start + 1, end).find((entry) => entry.startsWith("PATH="));
  const path = line?.slice("PATH=".length);
  return path ? path : null;
}

/** `first`'s entries, then those of `second` it lacks, in order, once each. */
export function mergePaths(first: string, second: string): string {
  const entries = [...first.split(delimiter), ...second.split(delimiter)].filter(Boolean);
  return [...new Set(entries)].join(delimiter);
}

/** Runs the login shell, interactive, and reads its PATH. */
export async function readLoginShellPath(
  shell: string,
  { timeoutMs = loginShellTimeoutMs, run = runHostCommand as Run } = {},
): Promise<{ path: string } | { why: () => string }> {
  // -i and -l: rc files and profile files both, as a terminal would read them.
  const result = await run(shell, ["-i", "-l", "-c", script], { timeoutMs });
  if (result.failure === "spawn")
    return { why: () => t("server.doctor.path.notStarted", { shell }) };
  if (result.failure === "timeout") {
    return {
      why: () => t("server.doctor.path.tooSlow", { shell, seconds: inFigures(timeoutMs / 1000) }),
    };
  }
  const path = pathFromShellOutput(result.stdout);
  if (path) return { path };
  return {
    why: () =>
      result.exitCode === 0
        ? t("server.doctor.path.nothingSaid", { shell })
        : t("server.doctor.path.exited", { shell, code: String(result.exitCode) }),
  };
}

/**
 * On Linux, puts the login shell's PATH in `env` (the server's own
 * environment, which every child's starts from). Elsewhere, changes nothing.
 */
export async function adoptLoginShellPath({
  platform = process.platform,
  env = process.env,
  timeoutMs = loginShellTimeoutMs,
  run = runHostCommand as Run,
}: {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  run?: Run;
} = {}): Promise<PathSource> {
  if (platform !== "linux") return { from: "own", why: null };
  const shell = loginShell(env);
  if (!shell) return { from: "own", why: () => t("server.doctor.path.whichShell") };
  const read = await readLoginShellPath(shell, { timeoutMs, run });
  if ("why" in read) return { from: "own", why: read.why };
  env.PATH = mergePaths(read.path, env.PATH ?? "");
  return { from: "login-shell", shell };
}
