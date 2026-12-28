// The one module that runs the user's own `git` and `gh`. The `git-spawns`
// ratchet keeps every other module from spawning them.
//
// Every call runs with an English locale, so messages parse the same on every
// machine; with every credential prompt off, so a call fails instead of
// waiting for a person who can't see it; and with a timeout for its kind. Every
// call runs as a process tree (processes/process-tree.ts), so one that times out
// is ended with everything it started: sh, ssh, a credential helper.

import { cleanEnvironment } from "../processes/process-tree.ts";
import { systemProcessTree } from "../processes/system-process-tree.ts";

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
  /**
   * Told each piece of stdout as it comes. Once it answers true the call is
   * stopped, and resolves with what it printed so far.
   */
  enough?: (piece: Buffer) => boolean;
  /** Added to the environment, such as `GIT_INDEX_FILE` for a scratch index. */
  env?: Record<string, string>;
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
  /** What it printed before failing; some commands report there, as `merge-tree` does. */
  readonly stdout: string;

  constructor(details: {
    command: string;
    args: readonly string[];
    failure: CallFailure;
    exitCode: number | null;
    stderr: string;
    stdout?: string;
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
    this.stdout = details.stdout ?? "";
  }
}

/** Runs `git <args>`. Rejects with `CommandError` unless it exits 0. */
export function runGit(args: readonly string[], options: RunOptions): Promise<RunResult> {
  return run("git", args, options, { ...gitEnvironment(), ...options.env });
}

/** git's own option for paths past Windows' 260 characters; none elsewhere. */
const longPaths: readonly string[] =
  process.platform === "win32" ? ["-c", "core.longpaths=true"] : [];

/**
 * Runs `git <args>` in a checkout, with long paths allowed on Windows: a
 * read unless `kind` says otherwise.
 */
export function runGitIn(
  cwd: string,
  args: readonly string[],
  options: Omit<RunOptions, "cwd" | "kind"> & { kind?: CallKind } = {},
): Promise<RunResult> {
  return runGit([...longPaths, ...args], { cwd, kind: "read", ...options });
}

/**
 * A read that takes no optional lock (`--no-optional-locks`), so reading the
 * status never rewrites the index, which the status feed watches.
 */
export function readGitIn(cwd: string, args: readonly string[]): Promise<RunResult> {
  return runGitIn(cwd, ["--no-optional-locks", ...args]);
}

/**
 * Runs `gh <args>`. Rejects with `CommandError` unless it exits 0.
 *
 * Tests set LOOM_FAKE_GH to a script that stands in for gh
 * (src/testing/fake-gh.ts); Node runs it with the same arguments.
 */
export function runGh(args: readonly string[], options: RunOptions): Promise<RunResult> {
  const fake = process.env.LOOM_FAKE_GH;
  const [command, fullArgs] = fake ? [process.execPath, [fake, ...args]] : ["gh", args];
  return run(command, fullArgs, options, {
    ...gitEnvironment(),
    GH_PROMPT_DISABLED: "1",
    GH_NO_UPDATE_NOTIFIER: "1",
    GH_SPINNER_DISABLED: "1",
    NO_COLOR: "1",
  });
}

/**
 * The variables that name a repository, which git sets for a hook: inherited,
 * they would make a call act on that repository instead of the one at its
 * `cwd`. git's own list, as `git rev-parse --local-env-vars` prints it.
 */
const repositoryVariables: ReadonlySet<string> = new Set([
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_CONFIG",
  "GIT_CONFIG_PARAMETERS",
  "GIT_CONFIG_COUNT",
  "GIT_OBJECT_DIRECTORY",
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_IMPLICIT_WORK_TREE",
  "GIT_GRAFT_FILE",
  "GIT_INDEX_FILE",
  "GIT_NO_REPLACE_OBJECTS",
  "GIT_REPLACE_REF_BASE",
  "GIT_PREFIX",
  "GIT_SHALLOW_FILE",
  "GIT_COMMON_DIR",
]);

/**
 * The environment every call gets, on top of the server's own, without the
 * variables that name a repository. A call that means to set one passes it in
 * `RunOptions.env`.
 */
function gitEnvironment(): NodeJS.ProcessEnv {
  const inherited = Object.entries(cleanEnvironment()).filter(
    // Windows' names are case-insensitive.
    ([key]) => !repositoryVariables.has(key.toUpperCase()),
  );
  const env: NodeJS.ProcessEnv = {
    ...Object.fromEntries(inherited),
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
    const stdout: Buffer[] = [];
    let stderr = "";
    const fail = (failure: CallFailure, exitCode: number | null, cause?: unknown) =>
      reject(
        new CommandError({
          command,
          args,
          failure,
          exitCode,
          stderr,
          stdout: Buffer.concat(stdout).toString("utf8"),
          cause,
        }),
      );

    if (options.signal?.aborted) return fail("aborted", null);
    const child = systemProcessTree().spawn({ command, args, cwd: options.cwd, env });

    let outputBytes = 0;
    let stopped: CallFailure | "enough" | null = null;
    let settled = false;

    const stop = (why: CallFailure | "enough") => {
      if (stopped) return;
      stopped = why;
      child.terminate();
      // Should a pipe outlive the tree, give up on it after a moment rather
      // than waiting for `close`.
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
      if (stopped && stopped !== "enough") return fail(stopped, exitCode);
      if (!stopped && exitCode !== 0) return fail("exit", exitCode);
      resolve({ stdout: Buffer.concat(stdout).toString("utf8"), stderr });
    };

    const count = (chunk: Buffer) => {
      outputBytes += chunk.length;
      if (outputBytes > maxOutputBytes) stop("timeout");
    };
    child.stdout.on("data", (chunk: Buffer) => {
      if (stopped === "enough") return;
      count(chunk);
      stdout.push(chunk);
      if (options.enough?.(chunk)) stop("enough");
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
    child.stdin.end(options.input);
  });
}
