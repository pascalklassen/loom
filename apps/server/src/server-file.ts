// `server.json` in the data folder (docs/decisions/loopback-security.md,
// "Credentials"): which server holds the folder, on which port, with which
// owner credential. One server per data folder, so the desktop app and
// `loom serve` never share one: a server claims the file before it opens the
// databases and refuses to start while another live server holds it. The CLI
// reads the file to find the server and its token.

import { readFile, rm } from "node:fs/promises";
import { connect } from "node:net";
import { join } from "node:path";
import { z } from "zod";
import { contractVersion } from "@loom/contract";
import { createFileExclusive, writeFileAtomic } from "./atomic-file.ts";

export const serverFileName = "server.json";

export const serverFile = z.object({
  pid: z.int().positive(),
  /** 0 while the server is starting. */
  port: z.int().nonnegative(),
  contractVersion: z.int(),
  /** The launch secret: the owner's bearer token. Empty while starting. */
  secret: z.string(),
  /** Milliseconds since the epoch. */
  startedAt: z.int().nonnegative(),
});
export type ServerFile = z.infer<typeof serverFile>;

/** Another live server holds the data folder. */
export class DataDirInUseError extends Error {
  readonly holder: ServerFile;

  constructor(dataDir: string, holder: ServerFile) {
    const where = holder.port > 0 ? `, on http://127.0.0.1:${holder.port}` : "";
    super(
      `Another Loom server (process ${holder.pid}${where}) is using the data folder ${dataDir}. ` +
        "Stop it first, or give this one another data folder.",
    );
    this.name = "DataDirInUseError";
    this.holder = holder;
  }
}

export interface ServerFileClaim {
  /** Records the port and owner token, once the server listens. */
  publish(port: number, secret: string): Promise<void>;
  /** Removes the file if it is still this server's. */
  release(): Promise<void>;
}

const mode = 0o600;

/**
 * Claims the data folder for this process, or throws DataDirInUseError. A
 * file left by a server that died is taken over: its pid is gone, or nothing
 * listens on its port any more (the pid was reused by something else).
 */
export async function claimServerFile(
  dataDir: string,
  options: { pid?: number; now?: () => number } = {},
): Promise<ServerFileClaim> {
  const path = join(dataDir, serverFileName);
  const pid = options.pid ?? process.pid;
  const startedAt = (options.now ?? Date.now)();
  const mine = (port: number, secret: string): ServerFile => ({
    pid,
    port,
    contractVersion,
    secret,
    startedAt,
  });

  for (let attempt = 0; ; attempt += 1) {
    if (await createFileExclusive(path, json(mine(0, "")), { mode })) break;
    const holder = await readServerFile(dataDir);
    if (holder && holder.pid !== pid && (await isLive(holder))) {
      throw new DataDirInUseError(dataDir, holder);
    }
    // Stale or unreadable: take it over, once. A second loss means another
    // server is starting right now.
    if (attempt > 0) throw new DataDirInUseError(dataDir, holder ?? mine(0, ""));
    await rm(path, { force: true });
  }

  return {
    publish: (port, secret) => writeFileAtomic(path, json(mine(port, secret)), { mode }),
    release: async () => {
      const holder = await readServerFile(dataDir);
      if (holder?.pid === pid) await rm(path, { force: true });
    },
  };
}

/** The data folder's `server.json`, or null when it is missing or unreadable. */
export async function readServerFile(dataDir: string): Promise<ServerFile | null> {
  try {
    const parsed = serverFile.safeParse(
      JSON.parse(await readFile(join(dataDir, serverFileName), "utf8")),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Whether the holder's process runs and, once it has a port, listens there. */
export async function isLive(holder: ServerFile): Promise<boolean> {
  if (!pidRuns(holder.pid)) return false;
  return holder.port === 0 || (await listens(holder.port));
}

function pidRuns(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it runs, under someone else.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function listens(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: "127.0.0.1", port });
    const done = (result: boolean) => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(1000, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

function json(file: ServerFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}
