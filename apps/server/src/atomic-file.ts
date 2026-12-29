// The one way Loom writes a file outside SQLite: write a temp file beside the
// target, fsync it, then rename it over the target. A crash at any point leaves
// either the old file or the new one, never a torn mix. The `file-writes`
// ratchet keeps other fs writes out of the server and the desktop shell.

import { randomBytes } from "node:crypto";
import { chmod, copyFile, open, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

export interface AtomicWriteOptions {
  /** File mode for a new file, e.g. 0o600 for a secret. */
  mode?: number;
  /** Test seam: runs after the temp file is durable and before the rename. */
  beforeRename?: (tempPath: string) => void | Promise<void>;
}

// Windows antivirus, indexers and editors hold files briefly; a rename onto a
// held file fails with one of these and works a moment later.
const transientRenameErrors = new Set(["EPERM", "EACCES", "EBUSY"]);
const renameRetryDelaysMs = [25, 50, 100, 150, 200, 250];

export async function writeFileAtomic(
  path: string,
  data: string | Uint8Array,
  options: AtomicWriteOptions = {},
): Promise<void> {
  await fillFileAtomic(path, async (tempPath) => {
    const handle = await open(tempPath, "wx", options.mode ?? 0o666);
    try {
      await handle.writeFile(data);
    } finally {
      await handle.close();
    }
    await syncFile(tempPath);
    await options.beforeRename?.(tempPath);
  });
}

/**
 * The same for a file something else writes, such as SQLite: `fill` leaves it
 * at the temp path it is given, durable (`syncFile`), or throws, and then nothing changed.
 */
export async function fillFileAtomic(
  path: string,
  fill: (tempPath: string) => Promise<void>,
): Promise<void> {
  const tempPath = `${tempPathPrefix(path)}${randomBytes(6).toString("hex")}.tmp`;
  try {
    await fill(tempPath);
    await renameWithRetry(tempPath, path);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => {});
    throw error;
  }
  await syncDirectory(dirname(path));
}

/** Copies a file nothing writes to. `check` sees the copy before it gets its name. */
export async function copyFileAtomic(
  from: string,
  to: string,
  check: (tempPath: string) => Promise<void>,
): Promise<void> {
  await fillFileAtomic(to, async (tempPath) => {
    await copyFile(from, tempPath);
    // A copy of a read-only file is one too, and couldn't be synced or written.
    const { mode } = await stat(tempPath);
    if (!(mode & 0o200)) await chmod(tempPath, mode | 0o200);
    await syncFile(tempPath);
    await check(tempPath);
  });
}

/**
 * Writes what comes into a file that isn't finished yet, from `at` on, as it comes;
 * from 0 on the file starts anew. Answers how long it is then. Its own name says
 * that it is unfinished: once it is whole and checked, `syncFile` and `moveFile` give
 * it its place. Throws a `RangeError` before it would grow over `limit`.
 */
export async function writeUnfinished(
  path: string,
  at: number,
  bytes: AsyncIterable<Uint8Array>,
  limit: number,
): Promise<number> {
  const handle = await open(path, at === 0 ? "w" : "r+");
  let end = at;
  try {
    for await (const chunk of bytes) {
      if (end + chunk.byteLength > limit) throw new RangeError("More came than was said");
      for (let written = 0; written < chunk.byteLength;) {
        const { bytesWritten } = await handle.write(
          chunk,
          written,
          chunk.byteLength - written,
          end + written,
        );
        written += bytesWritten;
      }
      end += chunk.byteLength;
    }
  } finally {
    await handle.close();
  }
  return end;
}

/** How the temp files for `path` begin, which a crash can leave behind. */
export function tempPathPrefix(path: string): string {
  return join(dirname(path), `.${basename(path)}.`);
}

/** Makes what was written to `path` durable. */
export async function syncFile(path: string): Promise<void> {
  // Windows syncs only what is open for writing.
  const handle = await open(path, "r+");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Gives a finished file its place, over what is there. */
export async function moveFile(from: string, to: string): Promise<void> {
  await renameWithRetry(from, to);
  await syncDirectory(dirname(to));
}

/**
 * The same for what is done once it has its name: a folder that can't be synced, as on
 * some network drives, doesn't make a failure of it.
 */
export async function moveFinished(from: string, to: string): Promise<void> {
  await renameWithRetry(from, to);
  await syncDirectory(dirname(to)).catch((error: unknown) => {
    console.warn(`${to} has its name, but its folder can't be synced:`, error);
  });
}

async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      const delay = renameRetryDelaysMs[attempt];
      const code = (error as NodeJS.ErrnoException).code;
      if (delay === undefined || !code || !transientRenameErrors.has(code)) throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

/**
 * Makes the rename itself durable. Windows can't open a directory for fsync,
 * and NTFS journals the rename, so it is skipped there.
 */
async function syncDirectory(dir: string): Promise<void> {
  if (process.platform === "win32") return;
  const handle = await open(dir, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/**
 * Creates `path` with `data`, durably, only if nothing is there. Resolves
 * false when the file already exists. The data folder's `server.json` is
 * claimed this way, so two servers can't both win.
 */
export async function createFileExclusive(
  path: string,
  data: string,
  options: { mode?: number } = {},
): Promise<boolean> {
  let handle;
  try {
    handle = await open(path, "wx", options.mode ?? 0o666);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
  await syncDirectory(dirname(path));
  return true;
}
