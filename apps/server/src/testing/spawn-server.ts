// Test helpers: start the real server entry as a child process, and make raw
// HTTP requests whose Host and Origin headers a test controls.

import { fork, type ChildProcess } from "node:child_process";
import { request } from "node:http";
import { fileURLToPath } from "node:url";
import { serverToHost, type ServerToHost } from "@loom/contract";

export interface SpawnedServer {
  port: number;
  secret: string;
  origin: string;
  cookie: string;
  child: ChildProcess;
  /** Asks the server for a login code, as Electron main does. */
  loginCode(): Promise<string>;
  stop(): Promise<void>;
}

const entry = fileURLToPath(new URL("../main.ts", import.meta.url));

export async function spawnServer(args: string[] = []): Promise<SpawnedServer> {
  const child = fork(entry, ["--port", "0", ...args], { stdio: ["ignore", "pipe", "pipe", "ipc"] });
  let stderr = "";
  child.stderr?.on("data", (chunk) => (stderr += String(chunk)));
  const messages = (async function* () {
    const queue: ServerToHost[] = [];
    let wake: (() => void) | null = null;
    child.on("message", (data) => {
      queue.push(serverToHost.parse(data));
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
  if (ready.done || ready.value.type !== "ready") throw new Error("expected ready");
  const { port, secret } = ready.value;
  let requests = 0;

  return {
    port,
    secret,
    origin: `http://127.0.0.1:${port}`,
    cookie: `loom_session_${port}=${secret}`,
    child,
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
    async stop() {
      if (child.exitCode !== null) return;
      const exited = new Promise((resolve) => child.once("exit", resolve));
      child.kill();
      await exited;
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
