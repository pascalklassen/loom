// Runs a short command on the host for the Doctor (plan step 5.7): `claude`,
// `reg`, PowerShell. As every child, it runs as a process tree; it is ended
// after its timeout.

import { text } from "node:stream/consumers";
import { checkClaudeVersion } from "../agents/claude/claude-cli.ts";
import { cleanEnvironment } from "../processes/process-tree.ts";
import { systemProcessTree } from "../processes/system-process-tree.ts";

export interface HostResult {
  /** Null when it couldn't start or was ended. */
  exitCode: number | null;
  stdout: string;
  stderr: string;
  /** Why it has no exit code. */
  failure: "spawn" | "timeout" | null;
}

export async function runHostCommand(
  command: string,
  args: readonly string[],
  { timeoutMs = 20_000 }: { timeoutMs?: number } = {},
): Promise<HostResult> {
  const child = systemProcessTree().spawn({ command, args, env: cleanEnvironment(), graceMs: 0 });
  child.stdin.end();
  const stdout = text(child.stdout);
  const stderr = text(child.stderr);
  let failure: HostResult["failure"] = null;
  const timer = setTimeout(() => {
    failure = "timeout";
    child.terminate();
  }, timeoutMs);
  const exitCode = await new Promise<number | null>((resolve) => {
    child.once("error", () => {
      failure = "spawn";
      resolve(null);
    });
    child.once("exit", (code) => resolve(code));
  });
  clearTimeout(timer);
  const [out, err] = await Promise.all([stdout.catch(() => ""), stderr.catch(() => "")]);
  return { exitCode: failure ? null : exitCode, stdout: out, stderr: err, failure };
}

/** A PowerShell script as `-EncodedCommand` wants it: base64 of UTF-16LE. */
export function encodePowerShell(script: string): string {
  return Buffer.from(script, "utf16le").toString("base64");
}

/** Runs a PowerShell script, passed encoded so no quoting can change it. */
export function runPowerShell(script: string, options?: { timeoutMs?: number }) {
  return runHostCommand(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-EncodedCommand", encodePowerShell(script)],
    options,
  );
}

/** The installed Claude Code's version; throws when it is missing or too old. */
export function installedClaudeVersion(executable: string): Promise<string> {
  return checkClaudeVersion(executable, systemProcessTree());
}
