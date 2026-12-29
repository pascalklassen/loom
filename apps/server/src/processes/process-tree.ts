// Every child the server starts runs as a process tree that it can end whole.
// Its root is the `loom-job` launcher: on Windows it holds the tree in a
// kill-on-close Job Object, on Linux it is a child subreaper that ends
// everything under it. Elsewhere (macOS, later) a tree is a process group.
// Ending a tree ends every process in it, detached and orphaned ones included,
// so nothing a Session or a git call started keeps a Worktree's files open.
//
// A tree also ends, whole, when its root exits on its own, and when the server
// dies.

import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import type { Readable, Writable } from "node:stream";

export interface SpawnSpec {
  command: string;
  args: readonly string[];
  cwd?: string;
  /** Passed as it is. Build it on `cleanEnvironment()`. */
  env: NodeJS.ProcessEnv;
  /** How long `stop()` waits, after ending stdin, before it ends the tree. */
  graceMs?: number;
}

export interface ProcessTree {
  /** Starts `spec.command` as the root of a new tree. A command that can't
   * start (not installed) reports it through the `error` event. */
  spawn(spec: SpawnSpec): TreeProcess;
}

/** Long enough for Claude Code's `SessionEnd` hooks after stdin ends. */
export const defaultGraceMs = 5000;

interface TreeEvents {
  exit: [code: number | null, signal: NodeJS.Signals | null];
  close: [code: number | null, signal: NodeJS.Signals | null];
  error: [error: Error];
}

/** How a platform starts a tree and ends it. */
export interface TreeRoot {
  child: ChildProcess;
  /** Ends every process in the tree at once. */
  endTree(): void;
  /** The error for an exit that means the command never started, or null.
   * A launcher that reports it apart from the exit code answers later. */
  startFailure(code: number | null): Error | null | Promise<Error | null>;
}

/**
 * A running tree, shaped like the Agent SDK's `SpawnedProcess`, so it can be
 * returned from `spawnClaudeCodeProcess` as it is. Its `kill()` stops with the
 * grace period, since the SDK calls it after a much shorter one of its own;
 * `kill("SIGKILL")` and `terminate()` end the tree at once.
 */
export class TreeProcess extends EventEmitter<TreeEvents> {
  readonly pid: number | undefined;
  readonly stdin: Writable;
  readonly stdout: Readable;
  readonly stderr: Readable;
  /** Settles when the root has exited, or failed to start, and the tree is ended. */
  readonly exited: Promise<void>;
  #exitCode: number | null = null;
  #signalCode: NodeJS.Signals | null = null;
  #killed = false;
  #done = false;
  #stopping: Promise<void> | null = null;
  readonly #root: TreeRoot;
  readonly #graceMs: number;

  constructor(root: TreeRoot, graceMs = defaultGraceMs) {
    super();
    const { child } = root;
    if (!child.stdin || !child.stdout || !child.stderr) {
      throw new Error("A tree's root needs piped stdio.");
    }
    this.#root = root;
    this.#graceMs = graceMs;
    this.pid = child.pid;
    this.stdin = child.stdin;
    this.stdout = child.stdout;
    this.stderr = child.stderr;
    // A root that exits before reading its input closes the pipe under us.
    this.stdin.on("error", () => {});
    // On Windows, one that never started (its folder is gone) leaves pipes nobody
    // opened, and Node says so on each. `error` tells of it; unheard, these would end
    // the server.
    this.stdout.on("error", () => {});
    this.stderr.on("error", () => {});
    this.exited = new Promise((resolve) => {
      const finish = () => {
        if (this.#done) return;
        this.#done = true;
        resolve();
      };
      child.once("error", (error) => {
        finish();
        this.emit("error", error);
      });
      // Whether the exit means the command never started; `close` follows
      // `exit`, so it waits on the same answer.
      let failed: Promise<Error | null> = Promise.resolve(null);
      child.once("exit", (code, signal) => {
        // Members the root left behind go with it.
        root.endTree();
        failed = Promise.resolve(root.startFailure(code)).catch(() => null);
        void failed.then((failure) => {
          finish();
          if (failure) {
            this.emit("error", failure);
            return;
          }
          this.#exitCode = code;
          this.#signalCode = signal;
          this.emit("exit", code, signal);
        });
      });
      child.once("close", (code, signal) => {
        void failed.then((failure) => {
          if (!failure) this.emit("close", code, signal);
        });
      });
    });
  }

  get exitCode(): number | null {
    return this.#exitCode;
  }

  get signalCode(): NodeJS.Signals | null {
    return this.#signalCode;
  }

  get killed(): boolean {
    return this.#killed;
  }

  /** Ends stdin, waits up to the grace period for the root to exit, then
   * ends the tree. Settles when the tree is gone. */
  stop(): Promise<void> {
    if (this.#done) return Promise.resolve();
    this.#stopping ??= (async () => {
      this.stdin.end();
      let timer: NodeJS.Timeout | undefined;
      const graceOver = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, this.#graceMs);
      });
      await Promise.race([this.exited, graceOver]);
      clearTimeout(timer);
      this.terminate();
      await this.exited;
    })();
    return this.#stopping;
  }

  /** Ends every process in the tree now. */
  terminate(): void {
    if (this.#done) return;
    this.#killed = true;
    this.#root.endTree();
  }

  /** As the SDK expects: `SIGKILL` terminates, any other signal stops. */
  kill(signal: NodeJS.Signals = "SIGTERM"): boolean {
    if (this.#done) return false;
    if (signal === "SIGKILL") this.terminate();
    else void this.stop();
    return true;
  }
}

/**
 * Variables that mark the process that started the server, not the user's own
 * setup: a parent Claude Code or Agent SDK session, an Orca session, Electron's
 * run-as-node switch. A child that inherited them would take itself for part
 * of that session.
 */
const inheritedMarkers = new Set([
  "CLAUDECODE",
  "CLAUDE_AGENT_SDK_VERSION",
  "CLAUDE_CODE_ARTIFACT",
  "CLAUDE_CODE_CHILD_NOTES_DIR",
  "CLAUDE_CODE_CHILD_SESSION",
  "CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS",
  "CLAUDE_CODE_ENTRYPOINT",
  "CLAUDE_CODE_EXECPATH",
  "CLAUDE_CODE_MESSAGING_SOCKET",
  "CLAUDE_CODE_MESSAGING_TOKEN",
  "CLAUDE_CODE_SDK_READS_SESSION_STATE",
  "CLAUDE_CODE_SESSION_ATTENDED",
  "CLAUDE_CODE_SESSION_ID",
  "CLAUDE_CODE_SSE_PORT",
  "CLAUDE_EFFORT",
  "CLAUDE_PID",
  "ELECTRON_RUN_AS_NODE",
]);

/**
 * The environment a child starts from: the server's own, without the variables
 * that belong to whatever started the server. The user's configuration, such
 * as `ANTHROPIC_API_KEY`, `CLAUDE_CONFIG_DIR` or `PATH`, stays.
 */
export function cleanEnvironment(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(env)) {
    const name = key.toUpperCase();
    if (inheritedMarkers.has(name) || name.startsWith("ORCA_")) continue;
    clean[key] = value;
  }
  return clean;
}
