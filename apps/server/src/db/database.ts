// Loom's one wrapper around `node:sqlite`. It opens an authoritative database
// so that an older build never damages a file a newer build wrote:
//
// - `user_version` is read before any other PRAGMA, because even turning on
//   WAL changes a file;
// - migrations are SQL files that only add, each applied in a transaction that
//   also records it. The first 44 are numbered, and `user_version` counts them.
//   Later ones are named by when they were written, so that two branches never
//   take the same name, and `loom_migrations` holds the ones a file has had
//   (docs/adr/0010-migrations-are-named-by-date.md). `user_version` counts
//   those too: builds from before the names tell a newer file by it;
// - a migration that an older build could not live with (it says
//   `-- raises-write-floor`) raises the write floor. A build that meets a
//   migration it doesn't know keeps writing rows to the file, unless that one
//   raised the floor: then it opens the file read-only.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { backup, DatabaseSync, type SQLInputValue, type StatementSync } from "node:sqlite";
import { t } from "@loom/language";
import { SpokenError } from "../settings/spoken-error.ts";

export interface Migration {
  /** The file's name without `.sql`: what a database remembers it by. */
  id: string;
  /** 1, 2, 3, … with no gaps for the old ones; null for one named by its date. */
  number: number | null;
  /** The id without its number or date. */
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

export class ReadOnlyDatabaseError extends SpokenError {
  constructor(path: string) {
    super(() => t("refused.files.databaseNewer", { path }));
    this.name = "ReadOnlyDatabaseError";
  }
}

const numberedFile = /^(\d{4})-([a-z0-9-]+)\.sql$/;
const datedFile = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})-([a-z0-9-]+)\.sql$/;
const floorMarker = /^--\s*raises-write-floor\s*$/m;

/**
 * Reads the migrations in `dir`, in order: `NNNN-name.sql`, then `YYYYMMDDhhmmss-name.sql`
 * by when they were written, in UTC. Throws on a gap in the numbers or a stray file.
 */
export function readMigrations(dir: string): Migration[] {
  const migrations = readdirSync(dir)
    .filter((file) => file.endsWith(".sql"))
    .toSorted()
    .map((file, index): Migration => {
      const sql = readFileSync(join(dir, file), "utf8");
      const id = file.slice(0, -".sql".length);
      const raisesWriteFloor = floorMarker.test(sql);
      const numbered = numberedFile.exec(file);
      if (numbered) {
        const number = Number(numbered[1]);
        if (number !== index + 1)
          throw new Error(`Migration ${file} should be number ${index + 1}`);
        return { id, number, name: numbered[2]!, sql, raisesWriteFloor };
      }
      const [, year, month, day, hour, minute, second, name] = datedFile.exec(file) ?? [];
      if (
        name === undefined ||
        Number.isNaN(Date.parse(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`))
      ) {
        throw new Error(
          `A migration is named by when it was written, in UTC, as 20261230114500-name.sql: ${file}`,
        );
      }
      return { id, number: null, name, sql, raisesWriteFloor };
    });
  return migrations;
}

/** Loom asks for a few hundred different things; some texts are put together, and come once. */
const mostPrepared = 500;

export interface OpenDatabaseOptions {
  path: string;
  migrations: readonly Migration[];
}

export class Database {
  readonly path: string;
  readonly mode: DatabaseMode;
  /** How many migrations the file has had, some of which this build may not know. */
  readonly fileVersion: number;
  readonly #db: DatabaseSync;
  #writes = 0;
  /** What was asked before, the last used last: reading an SQL text takes longer than most answers. */
  readonly #prepared = new Map<string, StatementSync>();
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
    for (let tried = 1; ; tried += 1) {
      try {
        await backup(this.#db, path);
        return;
      } catch (error) {
        if (!wasWriting(error) || tried === 100) throw error;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }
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
    return this.#prepare(sql).all(...params) as T[];
  }

  get<T>(sql: string, ...params: SQLInputValue[]): T | undefined {
    return this.#prepare(sql).get(...params) as T | undefined;
  }

  #prepare(sql: string): StatementSync {
    const statement = this.#prepared.get(sql) ?? this.#db.prepare(sql);
    this.#prepared.delete(sql);
    this.#prepared.set(sql, statement);
    if (this.#prepared.size > mostPrepared) {
      this.#prepared.delete(this.#prepared.keys().next().value!);
    }
    return statement;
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
            this.#prepare(sql).run(...params);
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
  let db = new DatabaseSync(path);
  let state: MigrationState;
  try {
    // First, before any PRAGMA that could change the file.
    state = migrationState(db, migrations);
  } catch (error) {
    db.close();
    throw error;
  }

  if (state.fenced) {
    db.close();
    db = new DatabaseSync(path, { readOnly: true });
    applyConnectionPragmas(db);
    return new Database(path, db, "newer-read-only", state.version);
  }

  try {
    // Changes the file, so only now. Already WAL in any file Loom wrote.
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA synchronous = FULL");
    applyConnectionPragmas(db);
    let { version } = state;
    // Also in a newer file: another branch's build may have migrated it, without these.
    for (const migration of state.missing) {
      transaction(db, () => {
        db.exec(migration.sql);
        if (migration.number === null) recordMigration(db, migration);
        if (migration.raisesWriteFloor) writeWriteFloor(db, version + 1);
        db.exec(`PRAGMA user_version = ${version + 1}`);
      });
      version += 1;
    }
    return new Database(path, db, state.newer ? "newer-writable" : "current", version);
  } catch (error) {
    db.close();
    throw error;
  }
}

/**
 * Whether opening `path` would migrate it: it is there, and lacks some of
 * `migrations`. Changes nothing.
 */
export function needsMigration({ path, migrations }: OpenDatabaseOptions): boolean {
  if (!existsSync(path)) return false;
  const db = new DatabaseSync(path);
  try {
    const { version, missing, fenced } = migrationState(db, migrations);
    return version > 0 && missing.length > 0 && !fenced;
  } finally {
    db.close();
  }
}

/** Whether a build that knows more than `migrations` has migrated the database. Changes nothing. */
export function isFromNewerBuild(db: DatabaseSync, migrations: readonly Migration[]): boolean {
  return migrationState(db, migrations).newer;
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

/**
 * Whether a backup never began because a write was under way. Node waits for one that
 * comes later, but gives up on one at the start, with an error that says there is none.
 */
const wasWriting = (error: unknown): boolean =>
  error instanceof Error && "errcode" in error && error.errcode === 0;

/** Settings of this connection only; none of them changes the file. */
function applyConnectionPragmas(db: DatabaseSync): void {
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec("PRAGMA foreign_keys = ON");
  // Up to 64 MB of what was read stay at hand, not 2: Search reads the texts of thousands
  // of Pages with each letter typed, and asking the system for them takes Windows long.
  db.exec("PRAGMA cache_size = -65536");
}

interface MigrationState {
  /** `user_version`: how many migrations the file has had. */
  version: number;
  /** Those of this build that the file hasn't had, in order. */
  missing: Migration[];
  /** It has had some that this build doesn't know. */
  newer: boolean;
  /** One of those raised the write floor, so this build must not write. */
  fenced: boolean;
}

/** What `db` has had of `migrations`. Only reads. */
function migrationState(db: DatabaseSync, migrations: readonly Migration[]): MigrationState {
  const numbered = migrations.filter(({ number }) => number !== null);
  numbered.forEach(({ number }, index) => {
    if (number !== index + 1) throw new Error("Numbered migrations must be 1, 2, 3, …");
  });
  const version = readUserVersion(db);
  const dated = hasTable(db, "loom_migrations")
    ? (db.prepare("SELECT id, raises_write_floor AS floor FROM loom_migrations").all() as {
        id: string;
        floor: number;
      }[])
    : [];
  const had = new Set(dated.map(({ id }) => id));
  const known = new Set(migrations.map(({ id }) => id));
  const unknown = dated.filter(({ id }) => !known.has(id));
  const numberedHad = version - dated.length;
  // Counted, but neither numbered here nor recorded: a build that keeps its migrations another way.
  const beyond = numberedHad > numbered.length;
  return {
    version,
    missing: migrations.filter(({ id, number }) =>
      number === null ? !had.has(id) : number > numberedHad,
    ),
    newer: unknown.length > 0 || beyond,
    fenced:
      unknown.some(({ floor }) => floor === 1) ||
      (beyond && readWriteFloor(db) > numbered.length + dated.length),
  };
}

function recordMigration(db: DatabaseSync, { id, raisesWriteFloor }: Migration): void {
  db.exec(
    "CREATE TABLE IF NOT EXISTS loom_migrations (id TEXT PRIMARY KEY, raises_write_floor INTEGER NOT NULL)",
  );
  db.prepare("INSERT INTO loom_migrations (id, raises_write_floor) VALUES (?, ?)").run(
    id,
    raisesWriteFloor ? 1 : 0,
  );
}

function hasTable(db: DatabaseSync, name: string): boolean {
  return (
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !==
    undefined
  );
}

function readUserVersion(db: DatabaseSync): number {
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number } | undefined;
  return row?.user_version ?? 0;
}

function readWriteFloor(db: DatabaseSync): number {
  if (!hasTable(db, "loom_meta")) return 0;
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
