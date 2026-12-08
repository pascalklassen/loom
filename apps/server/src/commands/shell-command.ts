// Runs a command the person typed (a Project's setup or check command) in the
// platform shell, as a process tree (docs/decisions/worktrees.md). Output is
// handed over as it arrives, stdout and stderr interleaved as printed.
//
// On Windows the command goes into a `.cmd` file that `cmd.exe` runs. Passing
// it as an argument instead would put it through two quoting schemes, the
// launcher's and cmd's, which disagree about quotes inside the command. The
// file lives in a folder the caller names, outside the working tree.

import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomic } from "../atomic-file.ts";
import { cleanEnvironment } from "../processes/process-tree.ts";
import { systemProcessTree } from "../processes/system-process-tree.ts";

export interface ShellCommandOptions {
  command: string;
  cwd: string;
  /** Where the Windows script goes; created when missing. */
  scriptDir: string;
  /** Names the script, e.g. `setup`. */
  name: string;
  /** Added to the cleaned environment. */
  env?: Record<string, string>;
  onOutput: (text: string) => void;
  signal?: AbortSignal;
  /** Stops the command after this long. None by default. */
  timeoutMs?: number;
}

export type ShellOutcome =
  | { kind: "exited"; exitCode: number | null }
  /** Stopped by the signal or the timeout. */
  | { kind: "stopped"; why: "aborted" | "timeout" }
  /** The shell couldn't start. */
  | { kind: "spawn-failed"; message: string };

export async function runShellCommand(options: ShellCommandOptions): Promise<ShellOutcome> {
  if (options.signal?.aborted) return { kind: "stopped", why: "aborted" };
  const env: NodeJS.ProcessEnv = {
    ...cleanEnvironment(),
    // A credential prompt would wait for a person who can't see it.
    GIT_TERMINAL_PROMPT: "0",
    GCM_INTERACTIVE: "never",
    ...options.env,
  };

  let command: string;
  let args: string[];
  if (process.platform === "win32") {
    await mkdir(options.scriptDir, { recursive: true });
    const script = join(options.scriptDir, `${options.name}.cmd`);
    // UTF-8, so a command with non-ASCII text reads as it was typed.
    await writeFileAtomic(script, `@echo off\r\nchcp 65001 >nul\r\n${options.command}\r\n`);
    command = process.env.ComSpec ?? "cmd.exe";
    // No /s: cmd then keeps the quotes around a script path with spaces.
    args = ["/d", "/c", script];
  } else {
    command = "/bin/sh";
    args = ["-c", options.command];
  }

  const child = systemProcessTree().spawn({ command, args, cwd: options.cwd, env, graceMs: 2000 });
  return new Promise<ShellOutcome>((resolve) => {
    let stopped: "aborted" | "timeout" | null = null;
    const stop = (why: "aborted" | "timeout") => {
      if (stopped) return;
      stopped = why;
      void child.stop();
    };
    const timer =
      options.timeoutMs === undefined
        ? undefined
        : setTimeout(() => stop("timeout"), options.timeoutMs);
    const onAbort = () => stop("aborted");
    options.signal?.addEventListener("abort", onAbort, { once: true });
    const done = (outcome: ShellOutcome) => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      resolve(outcome);
    };

    const decoder = { out: new TextDecoder(), err: new TextDecoder() };
    child.stdout.on("data", (chunk: Buffer) =>
      options.onOutput(decoder.out.decode(chunk, { stream: true })),
    );
    child.stderr.on("data", (chunk: Buffer) =>
      options.onOutput(decoder.err.decode(chunk, { stream: true })),
    );
    child.on("error", (error) => done({ kind: "spawn-failed", message: error.message }));
    child.on("close", (code) => {
      const rest = decoder.out.decode() + decoder.err.decode();
      if (rest) options.onOutput(rest);
      done(stopped ? { kind: "stopped", why: stopped } : { kind: "exited", exitCode: code });
    });
    child.stdin.end();
  });
}
