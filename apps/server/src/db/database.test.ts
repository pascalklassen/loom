import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test } from "vitest";
import { openCacheDatabase } from "./cache-database.ts";
import {
  needsMigration,
  openDatabase,
  readMigrations,
  ReadOnlyDatabaseError,
  type Migration,
  type WriteTransaction,
} from "./database.ts";
import { SettingsStore } from "../settings/settings.ts";
import { loomMigrations, openStores } from "./stores.ts";
import { pageInTrash } from "../trash/trash-table.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "loom-db-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const v1: Migration = {
  id: "0001-notes",
  number: 1,
  name: "notes",
  sql: "CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL);",
  raisesWriteFloor: false,
};
const v2: Migration = {
  id: "0002-notes-pinned",
  number: 2,
  name: "notes-pinned",
  sql: "ALTER TABLE notes ADD COLUMN pinned INTEGER;",
  raisesWriteFloor: false,
};
const v3Floor: Migration = {
  id: "0003-notes-owner",
  number: 3,
  name: "notes-owner",
  sql: "-- raises-write-floor\nCREATE TABLE owners (id INTEGER PRIMARY KEY);",
  raisesWriteFloor: true,
};

const dated = (id: string, sql: string, raisesWriteFloor = false): Migration => ({
  id,
  number: null,
  name: id.slice(15),
  sql,
  raisesWriteFloor,
});
const colour = dated("20270102120000-colour", "ALTER TABLE notes ADD COLUMN colour TEXT;");
const labels = dated("20270103120000-labels", "CREATE TABLE labels (id INTEGER PRIMARY KEY);");
const labelsFloor = dated("20270103120000-labels", labels.sql, true);

/** Every table, column and the version, to compare whole schemas. */
function schemaOf(path: string): unknown {
  const raw = new DatabaseSync(path, { readOnly: true });
  const result = {
    version: raw.prepare("PRAGMA user_version").get(),
    tables: raw.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all(),
  };
  raw.close();
  return result;
}

test("a new file is migrated to the latest version, in WAL", () => {
  const path = join(dir, "loom.db");
  const db = openDatabase({ path, migrations: [v1, v2] });
  expect(db.mode).toBe("current");
  db.write((tx) => tx.run("INSERT INTO notes (body, pinned) VALUES (?, ?)", "hi", 1));
  expect(db.all("SELECT body, pinned FROM notes")).toEqual([{ body: "hi", pinned: 1 }]);
  expect(db.get("PRAGMA journal_mode")).toEqual({ journal_mode: "wal" });
  db.close();
  expect(schemaOf(path)).toMatchObject({ version: { user_version: 2 } });
});

test("only a write that needn't last doesn't wait for the disk", () => {
  const db = openDatabase({ path: join(dir, "loom.db"), migrations: [v1] });
  // 1 waits for it only as the -wal file is emptied, 2 with each write.
  const waits = () => db.get<{ synchronous: number }>("PRAGMA synchronous")?.synchronous;
  const add = (body: string) => (tx: WriteTransaction) => {
    tx.run("INSERT INTO notes (body) VALUES (?)", body);
    return waits();
  };
  expect(db.writeUnhurried(add("an index"))).toBe(1);
  expect(db.write(add("the person's words"))).toBe(2);
  // Part of a write that has to last, it lasts too.
  expect(db.write(() => db.writeUnhurried(add("both")))).toBe(2);
  expect(() => db.writeUnhurried((tx) => tx.run("INSERT INTO nowhere VALUES (1)"))).toThrow(
    "nowhere",
  );
  expect(waits()).toBe(2);
  expect(db.all("SELECT body FROM notes")).toHaveLength(3);
  db.close();
});

test("running migrations twice changes nothing", () => {
  const path = join(dir, "loom.db");
  openDatabase({ path, migrations: [v1, v2] }).close();
  const before = schemaOf(path);
  const again = openDatabase({ path, migrations: [v1, v2] });
  expect(again.mode).toBe("current");
  again.close();
  expect(schemaOf(path)).toEqual(before);
});

test("an older file is brought up to date and keeps its rows", () => {
  const path = join(dir, "loom.db");
  const old = openDatabase({ path, migrations: [v1] });
  old.write((tx) => tx.run("INSERT INTO notes (body) VALUES ('kept')"));
  old.close();
  const db = openDatabase({ path, migrations: [v1, v2] });
  expect(db.all("SELECT body, pinned FROM notes")).toEqual([{ body: "kept", pinned: null }]);
  db.close();
});

test("a file stamped with a newer version opens read-only", () => {
  const path = join(dir, "loom.db");
  openDatabase({ path, migrations: [v1, v2, v3Floor] }).close();
  const before = readFileSync(path);

  const older = openDatabase({ path, migrations: [v1, v2] });
  expect(older.mode).toBe("newer-read-only");
  expect(older.fileVersion).toBe(3);
  expect(older.all("SELECT * FROM notes")).toEqual([]);
  expect(() => older.write((tx) => tx.run("INSERT INTO notes (body) VALUES ('x')"))).toThrow(
    ReadOnlyDatabaseError,
  );
  older.close();
  // Nothing about the file changed, not even its journal mode.
  expect(readFileSync(path).equals(before)).toBe(true);
});

test("a newer file whose write floor this build meets stays writable", () => {
  const path = join(dir, "loom.db");
  openDatabase({ path, migrations: [v1, v2] }).close();
  // A build that knows only v1 meets a v2 file whose floor is still 0.
  const older = openDatabase({ path, migrations: [v1] });
  expect(older.mode).toBe("newer-writable");
  older.write((tx) => tx.run("INSERT INTO notes (body) VALUES ('from the older build')"));
  older.close();
  const newer = openDatabase({ path, migrations: [v1, v2] });
  expect(newer.all("SELECT body FROM notes")).toEqual([{ body: "from the older build" }]);
  expect(newer.fileVersion).toBe(2);
  newer.close();
});

test("a failed migration leaves the file at the last good version", () => {
  const path = join(dir, "loom.db");
  const broken: Migration = { ...v2, sql: "ALTER TABLE nope ADD COLUMN x INTEGER;" };
  expect(() => openDatabase({ path, migrations: [v1, broken] })).toThrow(/no such table/);
  expect(schemaOf(path)).toMatchObject({ version: { user_version: 1 } });
});

test("migrations named by date run after the numbered ones, and the file remembers them", () => {
  const path = join(dir, "loom.db");
  openDatabase({ path, migrations: [v1] }).close();
  const all = [v1, v2, colour, labels];
  expect(needsMigration({ path, migrations: all })).toBe(true);
  const db = openDatabase({ path, migrations: all });
  expect(db.mode).toBe("current");
  expect(db.fileVersion).toBe(4);
  expect(db.all("SELECT id FROM loom_migrations")).toEqual([
    { id: "20270102120000-colour" },
    { id: "20270103120000-labels" },
  ]);
  expect(db.all("SELECT body, pinned, colour FROM notes")).toEqual([]);
  db.close();
  expect(needsMigration({ path, migrations: all })).toBe(false);
  const before = schemaOf(path);
  openDatabase({ path, migrations: all }).close();
  expect(schemaOf(path)).toEqual(before);
});

test("a migration with an earlier date that lands later still runs", () => {
  const path = join(dir, "loom.db");
  openDatabase({ path, migrations: [v1, labels] }).close();
  const migrations = [v1, colour, labels];
  expect(needsMigration({ path, migrations })).toBe(true);
  const db = openDatabase({ path, migrations });
  expect(db.mode).toBe("current");
  expect(db.all("SELECT colour FROM notes")).toEqual([]);
  expect(db.fileVersion).toBe(3);
  db.close();
});

test("builds of two branches take turns on one database, each with its own migration", () => {
  const path = join(dir, "loom.db");
  openDatabase({ path, migrations: [v1, colour] }).close();
  const other = openDatabase({ path, migrations: [v1, labels] });
  expect(other.mode).toBe("newer-writable");
  other.write((tx) => tx.run("INSERT INTO labels (id) VALUES (1)"));
  other.close();
  const merged = openDatabase({ path, migrations: [v1, colour, labels] });
  expect(merged.mode).toBe("current");
  expect(merged.all("SELECT id FROM labels")).toEqual([{ id: 1 }]);
  merged.close();
});

test("a dated migration that raises the write floor makes the file read-only without it", () => {
  const path = join(dir, "loom.db");
  openDatabase({ path, migrations: [v1, labelsFloor] }).close();
  const before = readFileSync(path);
  // One that also has a migration of its own to run leaves the file as it is.
  for (const migrations of [[v1], [v1, colour]]) {
    expect(needsMigration({ path, migrations })).toBe(false);
    const older = openDatabase({ path, migrations });
    expect(older.mode).toBe("newer-read-only");
    older.close();
  }
  expect(readFileSync(path).equals(before)).toBe(true);
});

/** All a build from before the dates reads: `user_version`, against how many migrations it has, and the floor. */
function seenByOldBuild(path: string, migrations: Migration[]): unknown {
  const db = openDatabase({ path, migrations });
  const floor = db.get("SELECT 1 FROM sqlite_master WHERE name = 'loom_meta'")
    ? db.get("SELECT value FROM loom_meta WHERE key = 'write_floor'")
    : undefined;
  const version = db.get("PRAGMA user_version");
  db.close();
  return { version, floor };
}

test("a build from before the dates sees that a file is newer, and its write floor", () => {
  expect(seenByOldBuild(join(dir, "open.db"), [v1, v2, colour])).toEqual({
    version: { user_version: 3 },
    floor: undefined,
  });
  expect(seenByOldBuild(join(dir, "fenced.db"), [v1, v2, labelsFloor])).toEqual({
    version: { user_version: 3 },
    floor: { value: "3" },
  });
});

test("migrations are read in order, and a name that is neither a number nor a time is refused", () => {
  const add = (file: string) => writeFileSync(join(dir, file), "SELECT 1;");
  for (const file of ["20270103120000-labels.sql", "0001-notes.sql", "20261230114500-colour.sql"]) {
    add(file);
  }
  expect(readMigrations(dir).map(({ id, number, name }) => [id, number, name])).toEqual([
    ["0001-notes", 1, "notes"],
    ["20261230114500-colour", null, "colour"],
    ["20270103120000-labels", null, "labels"],
  ]);
  for (const file of ["20261330114500-month.sql", "2026-12-30-dashes.sql", "0003-gap.sql"]) {
    add(file);
    expect(() => readMigrations(dir)).toThrow(file);
    rmSync(join(dir, file));
  }
});

test("deleting the cache database loses no data", () => {
  const first = openStores(dir);
  first.db.write((tx) =>
    tx.run(
      "INSERT INTO projects (id, name, path, path_key, base_branch, added_at) VALUES ('p', 'p', 'C:/p', 'c:/p', 'main', 1)",
    ),
  );
  first.cache.write((tx) =>
    tx.run("INSERT INTO cache_entries (key, value, updated_at) VALUES ('k', 'v', 1)"),
  );
  first.close();

  for (const file of readdirSync(dir).filter((name) => name.startsWith("cache.db"))) {
    rmSync(join(dir, file));
  }
  const second = openStores(dir);
  expect(second.db.all("SELECT id FROM projects")).toEqual([{ id: "p" }]);
  expect(second.cache.all("SELECT * FROM cache_entries")).toEqual([]);
  second.close();
  expect(existsSync(join(dir, "cache.db"))).toBe(true);
});

test("a cache from another version or a damaged cache starts empty", () => {
  const path = join(dir, "cache.db");
  const schema = "CREATE TABLE things (id TEXT PRIMARY KEY);";
  const v1Cache = openCacheDatabase({ path, version: 1, schema });
  v1Cache.write((tx) => tx.run("INSERT INTO things VALUES ('a')"));
  v1Cache.close();

  const v2Cache = openCacheDatabase({ path, version: 2, schema });
  expect(v2Cache.all("SELECT * FROM things")).toEqual([]);
  v2Cache.close();

  rmSync(path + "-wal", { force: true });
  rmSync(path + "-shm", { force: true });
  writeFileSync(
    path,
    "this is not a database, it is a sentence of more than 100 bytes. ".repeat(4),
  );
  const repaired = openCacheDatabase({ path, version: 2, schema });
  expect(repaired.all("SELECT * FROM things")).toEqual([]);
  repaired.close();
});

test("a database from before Tasks were Workspaces keeps its rows", () => {
  const path = join(dir, "loom.db");
  const all = loomMigrations();
  const before = all.findIndex((migration) => migration.name === "workspaces");
  openDatabase({ path, migrations: all.slice(0, before) }).close();
  const raw = new DatabaseSync(path);
  raw.exec(`INSERT INTO tasks (id, project_id, title, prompt, permission_mode, state, created_at, updated_at)
            VALUES ('t1', 'p1', 'Fix it', 'Fix it', 'default', 'open', 1, 1)`);
  raw.exec(`INSERT INTO sessions (id, project_id, kind, title, agent, state, permission_mode, created_at, updated_at, task_id)
            VALUES ('s1', 'p1', 'chat', 'Fix it', 'claude', 'idle', 'default', 1, 1, 't1')`);
  raw.close();

  const db = openDatabase({ path, migrations: all });
  expect(db.all("SELECT id, title, state FROM workspaces")).toEqual([
    { id: "t1", title: "Fix it", state: "open" },
  ]);
  expect(db.get("SELECT workspace_id FROM sessions WHERE id = 's1'")).toEqual({
    workspace_id: "t1",
  });
  db.close();
});

test("a Workspace whose removal had failed becomes close-failed; one mid-removal stays closing", () => {
  const path = join(dir, "loom.db");
  const all = loomMigrations();
  const before = all.findIndex((migration) => migration.name === "close-failed");
  openDatabase({ path, migrations: all.slice(0, before) }).close();
  const raw = new DatabaseSync(path);
  for (const [id, error] of [
    ["failed", "'The Worktree is locked'"],
    ["running", "NULL"],
  ] as const) {
    raw.exec(`INSERT INTO workspaces (id, project_id, title, prompt, permission_mode, state, last_error, created_at, updated_at)
              VALUES ('${id}', 'p1', 'Fix it', 'Fix it', 'default', 'closing', ${error}, 1, 1)`);
  }
  raw.close();

  const db = openDatabase({ path, migrations: all });
  expect(db.all("SELECT id, state FROM workspaces ORDER BY id")).toEqual([
    { id: "failed", state: "close-failed" },
    { id: "running", state: "closing" },
  ]);
  db.close();
});

test("the setting once called theme is the Appearance, and keeps what was chosen", () => {
  const path = join(dir, "loom.db");
  const all = loomMigrations();
  const before = all.findIndex((migration) => migration.name === "appearance");
  const old = openDatabase({ path, migrations: all.slice(0, before) });
  old.write((tx) => tx.run("INSERT INTO settings (key, value) VALUES ('theme', '\"dark\"')"));
  old.close();

  const db = openDatabase({ path, migrations: all });
  expect(new SettingsStore(db).read()).toMatchObject({ appearance: "dark", theme: "loom" });
  db.close();
});

test("Projects from when each had a repository keep it, and one may have none", () => {
  const path = join(dir, "loom.db");
  const all = loomMigrations();
  const before = all.findIndex(({ name }) => name === "projects-without-a-repository");
  openDatabase({ path, migrations: all.slice(0, before) }).close();
  const raw = new DatabaseSync(path);
  raw.exec(`INSERT INTO projects (id, name, path, path_key, base_branch, added_at, check_command)
            VALUES ('shop', 'Shop', '/code/shop', '/code/shop', 'main', 1, 'pnpm check')`);
  raw.close();

  const db = openDatabase({ path, migrations: all });
  expect(db.all("SELECT * FROM projects")).toEqual([
    {
      id: "shop",
      name: "Shop",
      path: "/code/shop",
      path_key: "/code/shop",
      base_branch: "main",
      added_at: 1,
      setup_command: null,
      check_command: "pnpm check",
      instructions: null,
    },
  ]);
  for (const id of ["garden", "trip"]) {
    db.write((tx) =>
      tx.run("INSERT INTO projects (id, name, added_at) VALUES (?, ?, 2)", id, "No code"),
    );
  }
  expect(db.all("SELECT id FROM projects WHERE path IS NULL")).toHaveLength(2);
  db.close();
});

test("Pages whose Project was removed before there was a Trash are in it, with a Project to restore", () => {
  const path = join(dir, "loom.db");
  const all = loomMigrations();
  const before = all.findIndex(({ name }) => name === "trash");
  openDatabase({ path, migrations: all.slice(0, before) }).close();
  const raw = new DatabaseSync(path);
  raw.exec("INSERT INTO projects (id, name, added_at) VALUES ('garden', 'Garden', 1)");
  for (const [page, project, at] of [
    ["beds", "garden", 2],
    ["roof", "shed", 3],
    ["walls", "shed", 4],
  ] as const) {
    raw.exec(`INSERT INTO pages (id, project_id, title, doc, format, version, created_at, updated_at)
              VALUES ('${page}', '${project}', '${page}', '{}', 1, 0, ${at}, ${at})`);
  }
  raw.close();

  const db = openDatabase({ path, migrations: all });
  expect(db.all("SELECT * FROM trash")).toEqual([
    { id: "shed", kind: "project", at: 4, author: "person", author_id: null, turn: null },
  ]);
  expect(db.all("SELECT id, name, path FROM projects ORDER BY id")).toEqual([
    { id: "garden", name: "Garden", path: null },
    { id: "shed", name: "shed", path: null },
  ]);
  expect(db.all(`SELECT id FROM pages WHERE ${pageInTrash} ORDER BY id`)).toEqual([
    { id: "roof" },
    { id: "walls" },
  ]);
  db.close();
});

/** A migration's SQL without its comments. */
const sqlOf = (migration: Migration) => migration.sql.replaceAll(/--.*$/gm, "");

test("Loom's own migrations only add, or rename behind a raised write floor", () => {
  const removing = loomMigrations()
    .filter((migration) => /\bDROP\b/i.test(sqlOf(migration)))
    .map((migration) => migration.name);
  expect(removing).toEqual([]);
  const renamingUnfenced = loomMigrations()
    .filter((migration) => /\bRENAME\b/i.test(sqlOf(migration)) && !migration.raisesWriteFloor)
    .map((migration) => migration.name);
  expect(renamingUnfenced).toEqual([]);
});

test("no migration is numbered any more: two branches would take the same number", () => {
  const numbered = loomMigrations().filter(({ number }) => number !== null);
  expect(numbered.at(-1)?.id, "name it by when you wrote it: 20261230114500-name.sql").toBe(
    "0044-templates",
  );
});

test("a copy is made while a write goes on", async () => {
  const db = openDatabase({ path: join(dir, "loom.db"), migrations: loomMigrations() });
  const path = join(dir, "copy.db");
  const copying = db.copyTo(path);
  // The copy's first step runs beside this, and finds the file taken.
  db.write((tx) => {
    tx.run("CREATE TABLE notes (text TEXT)");
    tx.run("INSERT INTO notes VALUES ('written meanwhile')");
    const until = performance.now() + 100;
    while (performance.now() < until);
  });
  await copying;
  const copy = new DatabaseSync(path);
  expect(copy.prepare("SELECT text FROM notes").all()).toEqual([{ text: "written meanwhile" }]);
  copy.close();
  db.close();
});
