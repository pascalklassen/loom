// Runs the Loom server in a utilityProcess: start it, learn its port and
// launch secret, restart it with backoff when it dies, stop it on quit. Main
// holds no domain logic; it only keeps the server alive and hands its
// credential to the window.

import { randomUUID } from "node:crypto";
import { utilityProcess, type UtilityProcess } from "electron";
import {
  serverToHost,
  type HostReminder,
  type Drawn,
  type HostToServer,
  type ServerToHost,
  type Settings,
} from "@loom/contract";
import type { ToDraw } from "./pictures.ts";

export interface ServerInfo {
  port: number;
  secret: string;
}

export interface ServerHostOptions {
  /** The server's built entry. */
  entry: string;
  /** 0 picks a free port; restarts reuse the port the first start got. */
  port: number;
  extraArgs: readonly string[];
  /** The language Loom speaks, before anything else and whenever that changes. */
  onLanguage: (language: Settings["language"]) => void;
  /** A day is near. It may come before the server is ready. */
  onRemind: (reminder: HostReminder) => void;
  /** Takes pictures of a Page, for the agent that wrote it, in windows signed in with `key`. */
  draw: (pageId: string, what: ToDraw, key: string) => Promise<Drawn>;
  /** Called after every start, the first included, before anything else talks to it. */
  onReady: (info: ServerInfo) => Promise<void> | void;
}

/** The server refused to start, and restarting won't help (its data folder is in use). */
export class ServerRefusedError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "ServerRefusedError";
  }
}

export class ServerHost {
  readonly #options: ServerHostOptions;
  #child: UtilityProcess | null = null;
  #port: number;
  #stopping = false;
  #failures = 0;
  #firstReady: ((info: ServerInfo) => void) | null = null;
  #firstRefused: ((error: ServerRefusedError) => void) | null = null;
  readonly #pending = new Map<string, (message: ServerToHost) => void>();

  constructor(options: ServerHostOptions) {
    this.#options = options;
    this.#port = options.port;
  }

  /**
   * Starts the server, retrying with backoff until one start succeeds.
   * Resolves at the first ready; later crashes restart it in the background.
   * Rejects with ServerRefusedError when the server refuses to start at all.
   */
  run(): Promise<ServerInfo> {
    return new Promise((resolve, reject) => {
      this.#firstReady = resolve;
      this.#firstRefused = reject;
      this.#start().catch(() => {
        // The exit handler logs the failure and schedules the retry.
      });
    });
  }

  #start(): Promise<ServerInfo> {
    return new Promise((resolve, reject) => {
      const child = utilityProcess.fork(
        this.#options.entry,
        ["--port", String(this.#port), ...this.#options.extraArgs],
        { serviceName: "Loom server", stdio: "pipe" },
      );
      this.#child = child;
      child.stdout?.on("data", (chunk) => process.stdout.write(`[server] ${chunk}`));
      child.stderr?.on("data", (chunk) => process.stderr.write(`[server] ${chunk}`));

      let ready = false;
      child.on("message", (data: unknown) => {
        const message = serverToHost.safeParse(data);
        if (!message.success) return;
        if (message.data.type === "ready") {
          ready = true;
          this.#port = message.data.port;
          const info = { port: message.data.port, secret: message.data.secret };
          void Promise.resolve(this.#options.onReady(info)).then(() => {
            this.#failures = 0;
            this.#firstReady?.(info);
            this.#firstReady = null;
            resolve(info);
          }, reject);
        } else if (message.data.type === "language") {
          this.#options.onLanguage(message.data.language);
        } else if (message.data.type === "remind") {
          this.#options.onRemind(message.data);
        } else if (message.data.type === "draw") {
          const { requestId, key, pageId, what } = message.data;
          void this.#options
            .draw(pageId, what, key)
            .catch((error: unknown) => {
              console.error("[desktop] No pictures of a Page:", error);
              return null;
            })
            .then((drawn) => {
              const answer: HostToServer = { type: "drawn", requestId, drawn };
              // As in #request: there is no target origin.
              // oxlint-disable-next-line unicorn/require-post-message-target-origin
              if (this.#child === child) child.postMessage(answer);
            });
        } else if (message.data.type === "refused") {
          this.#stopping = true;
          const error = new ServerRefusedError(message.data.reason);
          this.#firstRefused?.(error);
          this.#firstRefused = null;
          reject(error);
        } else {
          this.#pending.get(message.data.requestId)?.(message.data);
        }
      });
      child.on("exit", (code) => {
        if (this.#child === child) this.#child = null;
        if (!ready) reject(new Error(`The server exited with ${code} before it was ready`));
        if (!this.#stopping) this.#restartLater(code);
      });
    });
  }

  /** A one-time login code for "Open in browser". */
  async loginCode(): Promise<string> {
    const reply = await this.#request("login-code");
    if (reply.type !== "login-code") throw new Error("The server answered something else");
    return reply.code;
  }

  /** Why restarting now would cut work off, or null. */
  async busy(): Promise<string | null> {
    const reply = await this.#request("busy");
    if (reply.type !== "busy") throw new Error("The server answered something else");
    return reply.reason;
  }

  /** The person's GitHub token from gh, or null; kept by the caller in memory only. */
  async githubToken(): Promise<string | null> {
    const reply = await this.#request("github-token");
    if (reply.type !== "github-token") throw new Error("The server answered something else");
    return reply.token;
  }

  /** The person opened what a reminder is about, so it goes from every window. */
  reminderSeen(id: string): void {
    const message: HostToServer = { type: "reminder-seen", id };
    // As in #request.
    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    this.#child?.postMessage(message);
  }

  #request(
    type: Exclude<HostToServer["type"], "clock" | "drawn" | "reminder-seen">,
  ): Promise<ServerToHost> {
    const child = this.#child;
    if (!child) return Promise.reject(new Error("The server is not running"));
    const requestId = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(requestId);
        reject(new Error("The server did not answer"));
      }, 5000);
      this.#pending.set(requestId, (message) => {
        clearTimeout(timer);
        this.#pending.delete(requestId);
        resolve(message);
      });
      const request: HostToServer = { type, requestId };
      // A UtilityProcess port, not a window: there is no target origin.
      // oxlint-disable-next-line unicorn/require-post-message-target-origin
      child.postMessage(request);
    });
  }

  stop(): void {
    this.#stopping = true;
    this.#child?.kill();
    this.#child = null;
  }

  #restartLater(code: number): void {
    const delay = Math.min(250 * 2 ** this.#failures, 10_000);
    this.#failures += 1;
    console.error(`[desktop] The server exited with ${code}; restarting in ${delay} ms`);
    setTimeout(() => {
      if (this.#stopping) return;
      this.#start().catch(() => {
        // As in run(): the exit handler has it.
      });
    }, delay);
  }
}
