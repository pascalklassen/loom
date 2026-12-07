// The one module that runs the user's own `git` and `gh` (plan step 3.3). The
// `git-spawns` ratchet keeps every other module from spawning them.
//
// Every call runs with an English locale, so messages parse the same on every
// machine; with every credential prompt off, so a call fails instead of
// waiting for a person who can't see it; and with a timeout for its kind. A
// call that times out is killed with its whole process tree.

import { spawn, spawnSync } from "node:child_process";

/** What a call does, which sets its timeout. */
export type CallKind =
  /** Reads the repository: rev-parse, status, log. */
  | "read"
  /** Changes the repository on this machine: commit, worktree add, merge. */
  | "write"
  /** Talks to a remote: fetch, push, and every `gh` call that reaches GitHub. */
  | "network";

export const callTimeoutsMs: Record<CallKind, number> = {
  read: 30_000,
  write: 120_000,
  network: 300_000,
};

/** Output beyond this is a runaway call; it is killed. */
const maxOutputBytes = 16 * 1024 * 1024;

export interface RunOptions {
  /** The directory the call runs in. */
  cwd: string;
  kind: CallKind;
  /** Overrides the kind's timeout. */
  timeoutMs?: number;
  /** Written to stdin, which is then closed. Without it stdin is empty. */
  input?: string;
  signal?: AbortSignal;
}

export interface RunResult {
  stdout: string;
  stderr: string;
}

export type CallFailure =
  /** Exited with a non-zero code. */
  | "exit"
  /** Ran past its timeout, or past the output cap, and was killed. */
  | "timeout"
  /** Couldn't start, e.g. not installed. */
  | "spawn"
  /** Its signal aborted. */
  | "aborted";

export class CommandError extends Error {
  readonly command: string;
  readonly args: readonly string[];
  readonly failure: CallFailure;
  readonly exitCode: number | null;
  readonly stderr: string;

  constructor(details: {
    command: string;
    args: readonly string[];
    failure: CallFailure;
    exitCode: number | null;
    stderr: string;
    cause?: unknown;
  }) {
    const what = `${details.command} ${details.args.join(" ")}`;
    const why =
      details.failure === "exit"
        ? `exited with ${details.exitCode}: ${details.stderr.trim()}`
        : details.failure === "timeout"
          ? "timed out and was stopped"
          : details.failure === "aborted"
            ? "was cancelled"
            : "could not start";
    super(`${what} ${why}`, { cause: details.cause });
    this.name = "CommandError";
    this.command = details.command;
    this.args = details.args;
    this.failure = details.failure;
    this.exitCode = details.exitCode;
    this.stderr = details.stderr;
  }
}

/** Runs `git <args>`. Rejects with `CommandError` unless it exits 0. */
export function runGit(args: readonly string[], options: RunOptions): Promise<RunResult> {
  return run("git", args, options, gitEnvironment());
}

/** Runs `gh <args>`. Rejects with `CommandError` unless it exits 0. */
export function runGh(args: readonly string[], options: RunOptions): Promise<RunResult> {
  return run("gh", args, options, {
    ...gitEnvironment(),
    GH_PROMPT_DISABLED: "1",
    GH_NO_UPDATE_NOTIFIER: "1",
    GH_SPINNER_DISABLED: "1",
    NO_COLOR: "1",
  });
}

/** The environment every call gets, on top of the server's own. */
function gitEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    LC_ALL: "C",
    LANG: "C",
    GIT_TERMINAL_PROMPT: "0",
    // Git Credential Manager may open its own window despite the line above.
    GCM_INTERACTIVE: "never",
    // An editor would wait for a person; `true` accepts the default message.
    GIT_EDITOR: "true",
  };
  delete env.LANGUAGE;
  // A command the user set up themselves is kept as it is.
  env.GIT_SSH_COMMAND ??= "ssh -o BatchMode=yes";
  return env;
}

function run(
  command: string,
  args: readonly string[],
  options: RunOptions,
  env: NodeJS.ProcessEnv,
): Promise<RunResult> {
  const timeoutMs = options.timeoutMs ?? callTimeoutsMs[options.kind];
  return new Promise((resolve, reject) => {
    const fail = (failure: CallFailure, exitCode: number | null, cause?: unknown) =>
      reject(new CommandError({ command, args, failure, exitCode, stderr, cause }));

    if (options.signal?.aborted) return fail("aborted", null);
    const child = spawn(command, args, {
      cwd: options.cwd,
      env,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });

    const stdout: Buffer[] = [];
    let stderr = "";
    let outputBytes = 0;
    let stopped: CallFailure | null = null;
    let settled = false;

    const stop = (why: CallFailure) => {
      if (stopped) return;
      stopped = why;
      killTree(child.pid);
      // A grandchild that ignores the kill could hold the pipes open; give up
      // on it after a moment rather than waiting for `close`.
      setTimeout(() => finish(null), 2000).unref();
    };
    const timer = setTimeout(() => stop("timeout"), timeoutMs);
    const onAbort = () => stop("aborted");
    options.signal?.addEventListener("abort", onAbort, { once: true });

    const finish = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      if (stopped) return fail(stopped, exitCode);
      if (exitCode !== 0) return fail("exit", exitCode);
      resolve({ stdout: Buffer.concat(stdout).toString("utf8"), stderr });
    };

    const count = (chunk: Buffer) => {
      outputBytes += chunk.length;
      if (outputBytes > maxOutputBytes) stop("timeout");
    };
    child.stdout.on("data", (chunk: Buffer) => {
      count(chunk);
      stdout.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      count(chunk);
      stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      fail("spawn", null, error);
    });
    child.on("close", (code) => finish(code));
    // A child that exits before reading its input closes the pipe under us.
    child.stdin.on("error", () => {});
    child.stdin.end(options.input);
  });
}

/**
 * Ends a process and everything it started. On Windows a plain kill leaves
 * the children (sh, ssh, a credential helper) running. Elsewhere this kills
 * only the child until plan step 4.2's ProcessTree gives git a process group.
 */
function killTree(pid: number | undefined): void {
  if (pid === undefined) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
    return;
  }
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // Already gone.
  }
}
