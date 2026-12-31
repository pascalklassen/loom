// Test helpers: start the real server entry as a child process, and make raw
// HTTP requests whose Host and Origin headers a test controls.

import { fork, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { serverToHost, type HostReminder, type ServerToHost } from "@loom/contract";

export interface SpawnedServer {
  port: number;
  secret: string;
  origin: string;
  cookie: string;
  child: ChildProcess;
  /** The server's data folder. */
  dataDir: string;
  /** What the desktop app was given to show, the oldest first. */
  reminded: readonly HostReminder[];
  /** Asks the server for a login code, as Electron main does. */
  loginCode(): Promise<string>;
  /**
   * Moves the clock of a server started with `clock` (see clock.ts). Resolves
   * once what fell due by then is done, such as the daily backup.
   */
  setClock(at: Date): Promise<void>;
  stop(): Promise<void>;
}

const entry = fileURLToPath(new URL("../main.ts", import.meta.url));

/**
 * Starts the server with a new, empty data folder unless `dataDir` names one.
 * `stop()` deletes a folder it made. `home` is the server's home folder instead
 * of the person's. With `clock`, the server's time starts there and what it
 * does on a schedule waits for `setClock`. `env` adds to the test's own
 * environment.
 */
export async function spawnServer(
  args: string[] = [],
  options: { dataDir?: string; home?: string; clock?: Date; env?: Record<string, string> } = {},
): Promise<SpawnedServer> {
  const ownsDataDir = options.dataDir === undefined;
  const dataDir = options.dataDir ?? mkdtempSync(join(tmpdir(), "loom-server-"));
  const clock = options.clock ? ["--clock", options.clock.toISOString()] : [];
  const child = fork(entry, ["--port", "0", "--data-dir", dataDir, ...clock, ...args], {
    stdio: ["ignore", "pipe", "pipe", "ipc"],
    env: {
      ...process.env,
      ...(options.home === undefined ? {} : { HOME: options.home, USERPROFILE: options.home }),
      ...options.env,
    },
  });
  let stderr = "";
  child.stderr?.on("data", (chunk) => (stderr += String(chunk)));
  // A server that dies mid-test shows only as refused connections; say why.
  let stopping = false;
  child.once("exit", (code, signal) => {
    // A crash may be told only once a test's end has asked it to stop.
    if (!stopping || code) {
      console.error(`The test server exited on its own (${code ?? signal}):
${stderr.slice(-4_000)}`);
    }
  });
  const reminded: HostReminder[] = [];
  const messages = (async function* () {
    const queue: ServerToHost[] = [];
    let wake: (() => void) | null = null;
    child.on("message", (data) => {
      const message = serverToHost.parse(data);
      // It is told before anything else, and no test asks for it.
      if (message.type === "language") return;
      if (message.type === "remind") {
        const { type: _, ...reminder } = message;
        reminded.push(reminder);
        return;
      }
      queue.push(message);
      wake?.();
    });
    for (;;) {
      const next = queue.shift();
      if (next) yield next;
      else await new Promise<void>((resolve) => (wake = resolve));
    }
  })();

  const ready = await Promise.race([
    messages.next(),
    new Promise<never>((_, reject) =>
      child.once("exit", (code) => reject(new Error(`server exited ${code}: ${stderr}`))),
    ),
  ]);
  if (!ready.done && ready.value.type === "refused") {
    throw new Error(`server refused: ${ready.value.reason}`);
  }
  if (ready.done || ready.value.type !== "ready") throw new Error("expected ready");
  const { port, secret } = ready.value;
  let requests = 0;

  return {
    port,
    secret,
    origin: `http://127.0.0.1:${port}`,
    cookie: `loom_session_${port}=${secret}`,
    child,
    dataDir,
    reminded,
    async loginCode() {
      const requestId = String((requests += 1));
      child.send({ type: "login-code", requestId });
      for (;;) {
        const next = await messages.next();
        if (!next.done && next.value.type === "login-code" && next.value.requestId === requestId) {
          return next.value.code;
        }
      }
    },
    async setClock(at) {
      const requestId = String((requests += 1));
      child.send({ type: "clock", requestId, at: at.getTime() });
      for (;;) {
        const next = await messages.next();
        if (!next.done && next.value.type === "clock" && next.value.requestId === requestId) return;
      }
    },
    async stop() {
      stopping = true;
      // A child killed by a signal has a signalCode and no exitCode.
      if (child.exitCode === null && child.signalCode === null) {
        const exited = new Promise((resolve) => child.once("exit", resolve));
        // As a parent that goes away: the server shuts down, stopping its
        // Sessions and its watches, which on Windows hold their folders
        // until they are closed. A kill (TerminateProcess there) left the
        // folders held for a while after the exit. Killed if it hangs.
        if (child.connected) child.disconnect();
        else child.kill();
        const killing = setTimeout(() => child.kill(), 10_000);
        await exited;
        clearTimeout(killing);
      }
      if (ownsDataDir) rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export interface RawResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/**
 * One HTTP request with exactly the given headers (Node's fetch won't let a
 * caller set Host). An `upgrade: websocket` request resolves with status 101
 * when the server accepts it.
 */
export function rawRequest(
  port: number,
  options: { method?: string; path?: string; headers?: Record<string, string>; body?: string },
): Promise<RawResponse> {
  const headers: Record<string, string> = { host: `127.0.0.1:${port}`, ...options.headers };
  if (headers.upgrade === "websocket") {
    Object.assign(headers, {
      connection: "Upgrade",
      "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
      "sec-websocket-version": "13",
    });
  }
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: "127.0.0.1",
        port,
        method: options.method ?? "GET",
        path: options.path ?? "/",
        headers,
      },
      (res) => {
        let body = "";
        res.on("data", (chunk) => (body += String(chunk)));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      },
    );
    req.on("upgrade", (res, socket) => {
      socket.destroy();
      resolve({ status: res.statusCode ?? 0, headers: res.headers, body: "" });
    });
    req.on("error", reject);
    req.end(options.body);
  });
}
