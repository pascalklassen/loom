// A cache database: everything in it can be rebuilt from somewhere else (git,
// `gh`, Claude Code's own files), so it is never migrated. A file from another
// schema version, or one SQLite cannot read, is deleted and created afresh.

import { rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { Database } from "./database.ts";

export interface OpenCacheOptions {
  path: string;
  /** Raise it whenever `schema` changes. At least 1. */
  version: number;
  /** Creates every table, on an empty file. */
  schema: string;
}

export function openCacheDatabase(options: OpenCacheOptions): Database {
  if (!Number.isInteger(options.version) || options.version < 1) {
    throw new Error("A cache version is a positive integer");
  }
  try {
    return openOnce(options);
  } catch {
    // Unreadable: start over. Losing a cache costs a rebuild, nothing more.
    removeDatabaseFiles(options.path);
    return openOnce(options);
  }
}

function openOnce({ path, version, schema }: OpenCacheOptions): Database {
  let db = new DatabaseSync(path);
  try {
    const row = db.prepare("PRAGMA user_version").get() as { user_version: number } | undefined;
    const fileVersion = row?.user_version ?? 0;
    if (fileVersion !== version && fileVersion !== 0) {
      db.close();
      removeDatabaseFiles(path);
      db = new DatabaseSync(path);
    }
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA synchronous = NORMAL");
    db.exec("PRAGMA busy_timeout = 5000");
    if (fileVersion !== version) {
      db.exec("BEGIN IMMEDIATE");
      db.exec(schema);
      db.exec(`PRAGMA user_version = ${version}`);
      db.exec("COMMIT");
    }
    return new Database(path, db, "current", version);
  } catch (error) {
    if (db.isOpen) db.close();
    throw error;
  }
}

/** The database and its WAL companions. */
export function removeDatabaseFiles(path: string): void {
  for (const suffix of ["", "-wal", "-shm", "-journal"]) rmSync(path + suffix, { force: true });
}
