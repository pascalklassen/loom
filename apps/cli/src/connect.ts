// Finds the running Loom server through `server.json` in its data folder and
// makes a client for it, signed in with the owner token there
// (docs/decisions/loopback-security.md, "Credentials"). Calls go over HTTP
// with `Authorization: Bearer`; the server's guards let a bearer caller
// without a cookie skip the Origin check.

import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { ContractRouterClient } from "@orpc/contract";
import { serverFile, serverFileName, type Contract, type ServerFile } from "@loom/contract";

export type LoomClient = ContractRouterClient<Contract>;

export interface Connection {
  origin: string;
  server: ServerFile;
  client: LoomClient;
}

/** The server isn't there to talk to; the message says what to do. */
export class NotRunningError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotRunningError";
  }
}

/**
 * Where a server started without --data-dir keeps its databases: Electron's
 * `userData` for an app named "Loom". The server has the same function
 * (apps/server/src/data-dir.ts); the CLI may not import the server.
 */
export function defaultDataDir(env: NodeJS.ProcessEnv = process.env): string {
  const home = homedir();
  switch (process.platform) {
    case "win32":
      return join(env.APPDATA ?? join(home, "AppData", "Roaming"), "Loom");
    case "darwin":
      return join(home, "Library", "Application Support", "Loom");
    default:
      return join(env.XDG_CONFIG_HOME ?? join(home, ".config"), "Loom");
  }
}

export async function connect(dataDir: string): Promise<Connection> {
  const path = join(dataDir, serverFileName);
  const start = "Start the Loom app, or run `loom serve`.";
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch {
    throw new NotRunningError(`Loom isn't running: there's no ${path}. ${start}`);
  }
  const parsed = serverFile.safeParse(safeJson(text));
  if (!parsed.success) throw new NotRunningError(`Loom can't read ${path}. ${start}`);
  const server = parsed.data;
  if (server.port === 0 || server.secret === "") {
    throw new NotRunningError("Loom is starting. Try again in a moment.");
  }
  const origin = `http://127.0.0.1:${server.port}`;
  const client: LoomClient = createORPCClient(
    new RPCLink({
      url: `${origin}/rpc`,
      headers: { authorization: `Bearer ${server.secret}` },
      fetch: async (request, init) => {
        try {
          return await fetch(request, init);
        } catch {
          // server.json outlives a server that was killed.
          throw new NotRunningError(`Loom isn't running: nothing answers at ${origin}. ${start}`);
        }
      },
    }),
  );
  return { origin, server, client };
}

/**
 * The first event of a live subscription, which is always its snapshot
 * (docs/decisions/one-wire.md, "Transport"); the stream is then closed.
 */
export async function snapshotOf<T>(
  stream: Promise<AsyncIterator<{ type: string; data: unknown }>>,
): Promise<T> {
  const iterator = await stream;
  try {
    const first = await iterator.next();
    if (first.done || first.value.type !== "snapshot") {
      throw new Error("The server sent no snapshot.");
    }
    return first.value.data as T;
  } finally {
    await iterator.return?.();
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
