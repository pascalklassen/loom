// Loom's one wrapper around `node:sqlite`. It opens an authoritative database
// so that an older build never damages a file a newer build wrote:
//
// - `user_version` is read before any other PRAGMA, because even turning on
//   WAL changes a file;
// - migrations are numbered SQL files that only add, each applied in a
//   transaction that also raises `user_version`;
// - a migration that an older build could not live with (it says
//   `-- raises-write-floor`) raises the write floor in `loom_meta`. A build
//   that meets a newer file keeps writing rows to it while it knows the
//   floor, and opens it read-only once it doesn't.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { backup, DatabaseSync, type SQLInputValue } from "node:sqlite";

export interface Migration {
  /** 1, 2, 3, … with no gaps. It becomes `user_version`. */
  version: number;
  name: string;
  sql: string;
  /** Older builds may no longer write once this has run. */
  raisesWriteFloor: boolean;
}

/** How a database was opened. */
export type DatabaseMode =
  /** Up to date with this build. */
  | "current"
  /** Written by a newer build whose write floor this build meets. */
  | "newer-writable"
  /** Written by a newer build this build must not write to. */
  | "newer-read-only"
  /** What it held at one moment, on a connection of its own (`Database.asOfNow`). */
  | "as-of-then";

export class ReadOnlyDatabaseError extends Error {
  constructor(path: string) {
    super(
      `${path} was written by a newer version of Loom. This version can read it but not change it.`,
    );
    this.name = "ReadOnlyDatabaseError";
  }
}

const migrationFile = /^(\d{4})-([a-z0-9-]+)\.sql$/;
const floorMarker = /^--\s*raises-write-floor\s*$/m;

/** Reads `NNNN-name.sql` files from `dir`, in order. Throws on a gap or a stray file. */
export function readMigrations(dir: string): Migration[] {
  const migrations = readdirSync(dir)
    .filter((file) => file.endsWith(".sql"))
    .toSorted()
    .map((file, index): Migration => {
      const match = migrationFile.exec(file);
      if (!match) throw new Error(`Migration file names are NNNN-name.sql: ${file}`);
      const version = Number(match[1]);
      if (version !== index + 1) throw new Error(`Migration ${file} should be number ${index + 1}`);
      const sql = readFileSync(join(dir, file), "utf8");
      return { version, name: match[2]!, sql, raisesWriteFloor: floorMarker.test(sql) };
    });
  return migrations;
}

export interface OpenDatabaseOptions {
  path: string;
  migrations: readonly Migration[];
}

export class Database {
  readonly path: string;
  readonly mode: DatabaseMode;
  /** The schema version in the file, which may be above this build's. */
  readonly fileVersion: number;
  readonly #db: DatabaseSync;
  #writes = 0;
  /** What to call once the write under way has worked. */
  #afterwards: (() => void)[] = [];

  constructor(path: string, db: DatabaseSync, mode: DatabaseMode, fileVersion: number) {
    this.path = path;
    this.#db = db;
    this.mode = mode;
    this.fileVersion = fileVersion;
  }

  get readOnly(): boolean {
    return this.mode === "newer-read-only" || this.mode === "as-of-then";
  }

  /** False once it was closed: nothing can be read or written any more. */
  get isOpen(): boolean {
    return this.#db.isOpen;
  }

  /** How often this process wrote, so a copy can tell whether it is still current. */
  get writes(): number {
    return this.#writes;
  }

  /**
   * Copies the whole database, `-wal` file included, into a new file at `path`,
   * with SQLite's own backup. Reads and writes go on meanwhile.
   */
  async copyTo(path: string): Promise<void> {
    await backup(this.#db, path);
  }

  /**
   * The database as it is at this moment, to read from for as long as it stays open,
   * whatever is written meanwhile. Whoever asks closes it: until then the `-wal` file
   * only grows.
   */
  asOfNow(): Database {
    const db = new DatabaseSync(this.path, { readOnly: true });
    try {
      applyConnectionPragmas(db);
      db.exec("BEGIN");
      // A transaction sees what was there at its first read.
      db.prepare("SELECT count(*) FROM sqlite_master").get();
      return new Database(this.path, db, "as-of-then", this.fileVersion);
    } catch (error) {
      db.close();
      throw error;
    }
  }

  all<T>(sql: string, ...params: SQLInputValue[]): T[] {
    return this.#db.prepare(sql).all(...params) as T[];
  }

  get<T>(sql: string, ...params: SQLInputValue[]): T | undefined {
    return this.#db.prepare(sql).get(...params) as T | undefined;
  }

  /**
   * Runs `fn` in one write transaction. Called inside another it is part of that
   * one: when it throws, only what it did itself is taken back, and when the
   * outer one throws, all of it. Throws `ReadOnlyDatabaseError` without calling
   * `fn` when this build must not write.
   */
  write<T>(fn: (tx: WriteTransaction) => T): T {
    if (this.readOnly) throw new ReadOnlyDatabaseError(this.path);
    this.#writes += 1;
    const before = this.#afterwards.length;
    let result: T;
    try {
      result = transaction(this.#db, () =>
        fn({
          run: (sql, ...params) => {
            this.#db.prepare(sql).run(...params);
          },
          all: (sql, ...params) => this.all(sql, ...params),
          get: (sql, ...params) => this.get(sql, ...params),
        }),
      );
    } catch (error) {
      this.#afterwards.length = before;
      throw error;
    }
    if (!this.#db.isTransaction) for (const tell of this.#afterwards.splice(0)) tell();
    return result;
  }

  /**
   * The same for what Loom would find out again, such as an index of what it keeps: it
   * doesn't wait for the disk, which takes Windows long. A power cut may take the last
   * of these writes back, each of them whole. Inside another write it is part of that one.
   */
  writeUnhurried<T>(fn: (tx: WriteTransaction) => T): T {
    if (this.readOnly || this.#db.isTransaction) return this.write(fn);
    this.#db.exec("PRAGMA synchronous = NORMAL");
    // Many of them fill the `-wal` file, and emptying it waits for the disk as well.
    this.#db.exec("PRAGMA wal_autocheckpoint = 10000");
    try {
      return this.write(fn);
    } finally {
      this.#db.exec("PRAGMA wal_autocheckpoint = 1000");
      this.#db.exec("PRAGMA synchronous = FULL");
    }
  }

  /**
   * Calls `tell` once what was written is there for good: now, or when the write
   * that is under way has worked. Not at all when that is taken back.
   */
  afterWrite(tell: () => void): void {
    if (this.#db.isTransaction) this.#afterwards.push(tell);
    else tell();
  }

  close(): void {
    if (this.isOpen) this.#db.close();
  }
}

export interface WriteTransaction {
  run(sql: string, ...params: SQLInputValue[]): void;
  all<T>(sql: string, ...params: SQLInputValue[]): T[];
  get<T>(sql: string, ...params: SQLInputValue[]): T | undefined;
}

/** Opens (creating if missing) and migrates an authoritative database. */
export function openDatabase({ path, migrations }: OpenDatabaseOptions): Database {
  const known = migrations.length;
  migrations.forEach((migration, index) => {
    if (migration.version !== index + 1) throw new Error("Migrations must be numbered 1, 2, 3, …");
  });

  let db = new DatabaseSync(path);
  let fileVersion: number;
  let floor: number;
  try {
    // First, before any PRAGMA that could change the file.
    fileVersion = readUserVersion(db);
    floor = readWriteFloor(db);
  } catch (error) {
    db.close();
    throw error;
  }

  if (fileVersion > known && floor > known) {
    db.close();
    db = new DatabaseSync(path, { readOnly: true });
    applyConnectionPragmas(db);
    return new Database(path, db, "newer-read-only", fileVersion);
  }

  try {
    // Changes the file, so only now. Already WAL in any file Loom wrote.
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA synchronous = FULL");
    applyConnectionPragmas(db);
    if (fileVersion > known) return new Database(path, db, "newer-writable", fileVersion);

    for (const migration of migrations.slice(fileVersion)) {
      transaction(db, () => {
        db.exec(migration.sql);
        if (migration.raisesWriteFloor) writeWriteFloor(db, migration.version);
        db.exec(`PRAGMA user_version = ${migration.version}`);
      });
    }
    return new Database(path, db, "current", Math.max(fileVersion, known));
  } catch (error) {
    db.close();
    throw error;
  }
}

/**
 * Whether opening `path` would migrate it: it is there, and older than
 * `migrations`. Changes nothing.
 */
export function needsMigration({ path, migrations }: OpenDatabaseOptions): boolean {
  if (!existsSync(path)) return false;
  const db = new DatabaseSync(path);
  try {
    const version = readUserVersion(db);
    return version > 0 && version < migrations.length;
  } finally {
    db.close();
  }
}

/** Copies the database at `path`, which nothing has open, as `Database.copyTo` does. */
export async function copyDatabase(path: string, to: string): Promise<void> {
  const db = new DatabaseSync(path);
  try {
    await backup(db, to);
  } finally {
    db.close();
  }
}

/** Settings of this connection only; none of them changes the file. */
function applyConnectionPragmas(db: DatabaseSync): void {
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec("PRAGMA foreign_keys = ON");
  // Up to 64 MB of what was read stay at hand, not 2: Search reads the texts of thousands
  // of Pages with each letter typed, and asking the system for them takes Windows long.
  db.exec("PRAGMA cache_size = -65536");
}

function readUserVersion(db: DatabaseSync): number {
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number } | undefined;
  return row?.user_version ?? 0;
}

function readWriteFloor(db: DatabaseSync): number {
  const table = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'loom_meta'")
    .get();
  if (!table) return 0;
  const row = db.prepare("SELECT value FROM loom_meta WHERE key = 'write_floor'").get() as
    | { value: string }
    | undefined;
  return row ? Number(row.value) : 0;
}

function writeWriteFloor(db: DatabaseSync, floor: number): void {
  db.exec("CREATE TABLE IF NOT EXISTS loom_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  db.prepare(
    "INSERT INTO loom_meta (key, value) VALUES ('write_floor', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
  ).run(String(floor));
}

function transaction<T>(db: DatabaseSync, fn: () => T): T {
  const [begin, commit, rollback] = db.isTransaction
    ? ["SAVEPOINT part", "RELEASE part", "ROLLBACK TO part; RELEASE part"]
    : ["BEGIN IMMEDIATE", "COMMIT", "ROLLBACK"];
  db.exec(begin);
  try {
    const result = fn();
    db.exec(commit);
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec(rollback);
    throw error;
  }
}
