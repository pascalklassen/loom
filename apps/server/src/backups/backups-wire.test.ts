// Backups over the wire: a real server on its own data folder, with a clock
// the test sets. What it leaves in its folders is looked at as the person
// would find it, and opened as SQLite.

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import type { BackupStatus, LiveEvent } from "@loom/contract";
import { afterEach, beforeEach, expect, test } from "vitest";
import { openDatabase } from "../db/database.ts";
import { loomMigrations } from "../db/stores.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let root: string;
let dataDir: string;
let undo: (() => Promise<void> | void)[];
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "loom-backups-"));
  dataDir = join(root, "data");
  mkdirSync(dataDir);
  undo = [];
});
afterEach(async () => {
  for (const step of undo.toReversed()) await step();
  rmSync(root, { recursive: true, force: true });
});

/** A morning in the time zone the server runs in, which is the test's. */
const day = (month: number, date: number, hour = 9, year = 2026) =>
  new Date(year, month - 1, date, hour);

const later = (from: Date, days: number) =>
  new Date(from.getFullYear(), from.getMonth(), from.getDate() + days, from.getHours());

/** Where the backups beside the database lie. */
const beside = () => join(dataDir, "backups");

/** A new, empty folder. */
function folder(name: string): string {
  const path = join(root, name);
  mkdirSync(path);
  return path;
}

async function start(
  clock: Date,
  { where = dataDir, args = ["--agent", "fake"], env = {} as Record<string, string> } = {},
): Promise<[SpawnedServer, WsClient["client"]]> {
  const server = await spawnServer(args, { dataDir: where, clock, env });
  undo.push(() => server.stop());
  const { client, close } = await connectClient(server);
  undo.push(close);
  return [server, client];
}

/** The first event of a live stream, which holds everything. */
async function snapshot<S>(events: Promise<AsyncIterable<LiveEvent<S, unknown>>>): Promise<S> {
  for await (const event of await events) if (event.type === "snapshot") return event.data;
  throw new Error("The stream ended without a snapshot");
}

const status = (client: WsClient["client"]): Promise<BackupStatus> =>
  snapshot(client.backup.status());

/** The backups in a folder, oldest first. */
const backupsIn = (where: string) =>
  existsSync(where)
    ? readdirSync(where)
        .filter((name) => name.endsWith(".db"))
        .toSorted()
    : [];

const two = (part: number) => String(part).padStart(2, "0");

/** The local days the backups in a folder are of, oldest first: `12-28`, or with the year. */
const daysIn = (where: string, withYear?: "year") =>
  backupsIn(where).map((name) => {
    const [, date, time] = /^loom-(.+)T(.+)Z\.db$/.exec(name)!;
    const at = new Date(`${date}T${time!.replaceAll("-", ":")}Z`);
    const local = `${two(at.getMonth() + 1)}-${two(at.getDate())}`;
    return withYear ? `${at.getFullYear()}-${local}` : local;
  });

/** What a client can see of Loom. */
const everything = async (from: WsClient["client"]) => {
  const sessions = await snapshot(from.session.list());
  return {
    projects: await snapshot(from.project.list()),
    sessions,
    chats: await Promise.all(
      sessions.map(({ id }) => snapshot(from.session.subscribe({ sessionId: id }))),
    ),
    workspaces: await snapshot(from.workspace.list()),
    settings: await snapshot(from.settings.get()),
  };
};

test("a backup put in the place of loom.db brings back all that went in", async () => {
  const [server, client] = await start(day(12, 1));
  const repo = await makeRepo("kept-safe");
  undo.push(() => rmSync(dirname(repo), { recursive: true, force: true }));

  const project = await client.project.add({ path: repo });
  await client.project.add({ name: "No code yet" });
  await client.settings.update({ appearance: "dark", favourites: [`project:${project.id}`] });
  const chat = await client.session.create({ projectId: project.id, text: "Remember the milk" });
  await expect
    .poll(
      async () => (await snapshot(client.session.list())).find(({ id }) => id === chat.id)?.state,
    )
    .toBe("idle");
  const wentIn = await everything(client);
  await client.backup.make();
  await client.settings.update({ appearance: "light" });

  const restored = join(root, "restored");
  mkdirSync(restored);
  const newest = backupsIn(beside()).at(-1)!;
  copyFileSync(join(beside(), newest), join(restored, "loom.db"));
  await server.stop();
  const [, again] = await start(day(12, 2), { where: restored });
  expect(await everything(again)).toEqual(wentIn);
  expect(wentIn.chats[0]).toMatchObject({
    entries: expect.arrayContaining([
      expect.objectContaining({ event: { type: "user-message", text: "Remember the milk" } }),
    ]),
  });
});

test("a backup is made while Loom is written to, and holds what was written before", async () => {
  const [, client] = await start(day(12, 1));
  await client.settings.update({ worktreeRoot: "/before" });
  const making = client.backup.make();
  const writes = Array.from({ length: 30 }, (_, count) =>
    client.settings.update({ favourites: [`project:${count}`] }),
  );
  await Promise.all([making, ...writes]);
  expect(await making).toMatchObject({ doing: null, failure: null });

  const [newest] = backupsIn(beside()).toReversed();
  const db = new DatabaseSync(join(beside(), newest!), { readOnly: true });
  const saved = db.prepare("SELECT value FROM settings WHERE key = 'worktreeRoot'").get();
  db.close();
  expect(saved).toEqual({ value: '"/before"' });
  // One file that needs no other: nothing of SQLite's own is left beside it.
  expect(readdirSync(beside()).filter((name) => /-wal|-shm|-journal|\.tmp$/.test(name))).toEqual(
    [],
  );
});

test("Loom answers while a big backup and its copy are checked", async () => {
  const path = join(dataDir, "loom.db");
  openDatabase({ path, migrations: loomMigrations() }).close();
  const db = new DatabaseSync(path);
  // Short rows in two indexes: SQLite takes a second for a check of these 30 MB.
  db.exec(`
    CREATE TABLE filler (id INTEGER PRIMARY KEY, a TEXT, b TEXT);
    CREATE INDEX filler_a ON filler (a);
    CREATE INDEX filler_b ON filler (b);
    WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 300000)
      INSERT INTO filler SELECT i, hex(randomblob(8)), hex(randomblob(8)) FROM n;
  `);
  db.close();
  const [, client] = await start(day(12, 1));
  await expect.poll(async () => (await status(client)).madeAt, { timeout: 20_000 }).not.toBeNull();

  const picked = folder("other-disk");
  const making = { done: false };
  const going = (async () => {
    await client.backup.pickFolder({ folder: picked });
    await client.settings.update({ appearance: "dark" });
    return client.backup.make();
  })().finally(() => (making.done = true));
  let longest = 0;
  while (!making.done) {
    const asked = performance.now();
    await client.system.health();
    longest = Math.max(longest, performance.now() - asked);
  }
  expect(await going).toMatchObject({ failure: null, secondCopy: { problem: null } });

  const copy = new DatabaseSync(join(picked, backupsIn(picked).at(-1)!), { readOnly: true });
  const started = performance.now();
  expect(copy.prepare("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
  const checking = performance.now() - started;
  copy.close();
  expect(longest).toBeLessThan(checking / 2);
}, 60_000);

test("one is made each day something changed, also when midnight passes while Loom runs", async () => {
  const [server, client] = await start(day(12, 1, 22));
  await expect.poll(() => daysIn(beside())).toEqual(["12-01"]);

  await client.settings.update({ appearance: "dark" });
  await server.setClock(day(12, 1, 23));
  expect(daysIn(beside())).toEqual(["12-01"]);
  await server.setClock(day(12, 2, 0));
  expect(daysIn(beside())).toEqual(["12-01", "12-02"]);

  // Two days on which nothing happened, one of them with a restart.
  await server.setClock(day(12, 3));
  await server.stop();
  const [again, client2] = await start(day(12, 4));
  await again.setClock(day(12, 4, 10));
  expect(daysIn(beside())).toEqual(["12-01", "12-02"]);

  await client2.settings.update({ appearance: "light" });
  await again.setClock(day(12, 4, 11));
  expect(daysIn(beside())).toEqual(["12-01", "12-02", "12-04"]);
  expect(await status(client2)).toMatchObject({ failure: null, secondCopy: null });
});

test("7 daily, 4 weekly and 12 monthly ones stay, in both places, and nothing Loom didn't make goes", async () => {
  const picked = folder("picked");
  const strangers = ["loom-2020-01-01T12-00-00Z.db", "holiday.jpg"];
  for (const name of strangers) writeFileSync(join(picked, name), "not Loom's");
  const [server, client] = await start(day(11, 2, 9, 2025));
  await client.backup.pickFolder({ folder: picked });

  // Every Sunday for a year, then every day.
  const days: Date[] = [];
  for (let at = day(11, 9, 9, 2025); at < day(11, 23); at = later(at, 7)) days.push(at);
  for (let at = day(11, 23); at <= day(12, 28); at = later(at, 1)) days.push(at);
  for (const [count, at] of days.entries()) {
    await client.settings.update({ favourites: [`project:${count}`] });
    await server.setClock(at);
  }

  const kept = [
    // Monthly: the last Sunday of each.
    "2025-12-28",
    "2026-01-25",
    "2026-02-22",
    "2026-03-29",
    "2026-04-26",
    "2026-05-31",
    "2026-06-28",
    "2026-07-26",
    "2026-08-30",
    "2026-09-27",
    "2026-10-25",
    "2026-11-29",
    // Weekly: older than the daily ones.
    "2026-12-06",
    "2026-12-13",
    "2026-12-20",
    "2026-12-21",
    // Daily.
    "2026-12-22",
    "2026-12-23",
    "2026-12-24",
    "2026-12-25",
    "2026-12-26",
    "2026-12-27",
    "2026-12-28",
  ];
  expect(daysIn(beside(), "year")).toEqual(kept);
  expect(daysIn(picked, "year")).toEqual(["2020-01-01", ...kept]);
  for (const name of strangers) expect(readFileSync(join(picked, name), "utf8")).toBe("not Loom's");
}, 120_000);

test("copies in a folder picked before go when their time is up, once it can be reached", async () => {
  const [server, client] = await start(day(11, 2, 9, 2025));
  const [first, second] = [folder("first"), folder("second")];
  const strangers = ["loom-2025-11-01T12-00-00Z.db", "holiday.jpg"];
  for (const name of strangers) writeFileSync(join(first, name), "not Loom's");
  let changes = 0;
  const nextDay = async (at: Date) => {
    await client.settings.update({ favourites: [`project:${(changes += 1)}`] });
    await server.setClock(at);
  };
  await client.backup.pickFolder({ folder: first });
  for (let date = 3; date <= 9; date += 1) await nextDay(day(11, date, 9, 2025));
  await client.backup.pickFolder({ folder: second });
  expect(daysIn(first, "year")).toEqual(
    ["01", "02", "03", "04", "05", "06", "07", "08", "09"].map((date) => `2025-11-${date}`),
  );

  // The last of a week stays as it does beside the database.
  for (let date = 10; date <= 16; date += 1) await nextDay(day(11, date, 9, 2025));
  expect(daysIn(first, "year")).toEqual(["2025-11-01", "2025-11-02", "2025-11-09"]);
  expect(daysIn(beside(), "year").slice(0, 2)).toEqual(["2025-11-02", "2025-11-09"]);

  // A year on, its disk is away, and comes back.
  renameSync(first, `${first}-away`);
  for (let month = 1; month <= 14; month += 1) await nextDay(day(11 + month, 20, 9, 2025));
  expect(existsSync(first)).toBe(false);
  expect(await status(client)).toMatchObject({ secondCopy: { folder: second, problem: null } });
  renameSync(`${first}-away`, first);
  await server.setClock(day(11 + 14, 20, 10, 2025));
  expect(readdirSync(first).toSorted()).toEqual(strangers.toSorted());
  expect(daysIn(second)).toEqual(daysIn(beside()));
}, 60_000);

/** A Loom that has a backup of each of the first eight days of December. */
async function eightDays(): Promise<[SpawnedServer, WsClient["client"]]> {
  const [server, client] = await start(day(12, 1));
  await expect.poll(() => daysIn(beside())).toEqual(["12-01"]);
  for (let date = 2; date <= 8; date += 1) {
    await client.settings.update({ favourites: [`project:${date}`] });
    await server.setClock(day(12, date));
  }
  expect(backupsIn(beside())).toHaveLength(8);
  return [server, client];
}

test("one that can't be written costs no old one, and the next look makes up for it", async () => {
  const [server, client] = await eightDays();
  const before = backupsIn(beside());
  await client.settings.update({ appearance: "dark" });
  const notes = join(beside(), "backups.json");
  rmSync(notes);
  mkdirSync(join(notes, "in the way"), { recursive: true });
  await server.setClock(day(12, 9));
  expect(await status(client)).toMatchObject({ doing: null, failure: expect.any(String) });
  expect(backupsIn(beside())).toEqual(before);

  rmSync(notes, { recursive: true });
  await server.setClock(day(12, 9, 10));
  expect(await status(client)).toMatchObject({ failure: null });
  // The week's last day before the daily ones stays as its weekly one.
  expect(daysIn(beside())).toEqual(before.map((_, index) => `12-0${index + 2}`));
});

test("a folder that has the newest one isn't blamed for a backup that failed", async () => {
  const [server, client] = await start(day(12, 1));
  await client.backup.pickFolder({ folder: folder("other-disk") });
  // No backup can be noted, so none is made.
  const notes = join(beside(), "backups.json");
  rmSync(notes);
  mkdirSync(join(notes, "in the way"), { recursive: true });
  await client.settings.update({ theme: "dark" });
  await server.setClock(day(12, 2));
  expect(await status(client)).toMatchObject({
    failure: expect.any(String),
    secondCopy: { copiedAt: expect.any(Number), problem: null, lateDays: null },
  });

  // Without a new one for a week, the folder is late, and why is said.
  await server.setClock(day(12, 8));
  const { failure, secondCopy } = await status(client);
  expect(secondCopy).toMatchObject({
    problem: `Loom couldn't make a new backup. ${failure}`,
    lateDays: 7,
  });

  rmSync(notes, { recursive: true });
  await server.setClock(day(12, 8, 10));
  expect(await status(client)).toMatchObject({
    failure: null,
    secondCopy: { problem: null, lateDays: null },
  });
});

test("a damaged one isn't kept, and costs no old one", async () => {
  const [server] = await eightDays();
  const before = backupsIn(beside());
  await server.stop();
  spoilAnIndex(join(dataDir, "loom.db"));

  const [, client] = await start(day(12, 9));
  await expect.poll(async () => (await status(client)).failure).toMatch(/^The copy is damaged: /);
  expect(backupsIn(beside())).toEqual(before);
  const shown = await client.backup.make();
  expect(shown).toMatchObject({ failure: expect.stringMatching(/damaged/) });
  expect(backupsIn(beside())).toEqual(before);
});

/** Writes over a page of the database that Loom doesn't read by itself. */
function spoilAnIndex(path: string): void {
  const db = new DatabaseSync(path);
  const { page } = db
    .prepare(
      "SELECT rootpage AS page FROM sqlite_master WHERE type = 'index' AND tbl_name = 'named_layouts'",
    )
    .get() as { page: number };
  const { page_size: size } = db.prepare("PRAGMA page_size").get() as { page_size: number };
  db.close();
  const bytes = readFileSync(path);
  bytes.fill(0xff, (page - 1) * size, page * size);
  writeFileSync(path, bytes);
}

/** A data folder as the Loom before the last migration left it. */
function olderLoom(): number {
  const before = loomMigrations().slice(0, -1);
  const db = openDatabase({ path: join(dataDir, "loom.db"), migrations: before });
  db.write((tx) => {
    tx.run("INSERT INTO settings (key, value) VALUES ('theme', '\"dark\"')");
    tx.run(`INSERT INTO projects (id, name, path, path_key, base_branch, added_at)
            VALUES ('shop', 'Shop', '/code/shop', '/code/shop', 'main', 1)`);
  });
  db.close();
  return before.length;
}

/** The version of a database's tables, its Appearance, which was called theme once, and its Projects' names. */
function lookInto(path: string): { version: number; appearance: string; projects: unknown[] } {
  const db = new DatabaseSync(path, { readOnly: true });
  const { user_version: version } = db.prepare("PRAGMA user_version").get() as {
    user_version: number;
  };
  const row = db.prepare("SELECT value FROM settings WHERE key IN ('theme', 'appearance')").get();
  const projects = db.prepare("SELECT name FROM projects").all();
  db.close();
  return { version, appearance: String(row?.value), projects: projects.map(({ name }) => name) };
}

test("one is made before an update changes the database", async () => {
  const before = olderLoom();
  const [, client] = await start(day(12, 1));
  const [name, ...others] = backupsIn(beside());
  expect(others).toEqual([]);
  expect(lookInto(join(beside(), name!))).toEqual({
    version: before,
    appearance: '"dark"',
    projects: ["Shop"],
  });
  expect(lookInto(join(dataDir, "loom.db"))).toEqual({
    version: before + 1,
    appearance: '"dark"',
    projects: ["Shop"],
  });
  expect(await status(client)).toMatchObject({ madeAt: expect.any(Number), failure: null });
});

test("an update that can't be backed up stops, says so, and changes nothing", async () => {
  const before = olderLoom();
  writeFileSync(beside(), "a file where the folder goes");
  await expect(start(day(12, 1))).rejects.toThrow(
    /^server refused: This version of Loom has to change its database, and couldn't back it up first\. .+ Nothing was changed\./,
  );
  expect(lookInto(join(dataDir, "loom.db"))).toEqual({
    version: before,
    appearance: '"dark"',
    projects: ["Shop"],
  });

  rmSync(beside());
  await start(day(12, 1));
  expect(backupsIn(beside())).toHaveLength(1);
});

test("a second copy goes into the picked folder, and once it is 7 days late the status says so and why", async () => {
  const [server, client] = await start(day(12, 1));
  expect(await status(client)).toMatchObject({ secondCopy: null });
  const picked = folder("other-disk");
  const shown = await client.backup.pickFolder({ folder: picked });
  expect(shown.secondCopy).toEqual({
    folder: picked,
    copiedAt: expect.any(Number),
    problem: null,
    lateDays: null,
  });
  expect(backupsIn(picked)).toEqual(backupsIn(beside()));

  // The disk is taken away. Loom goes on, and speaks up after a week.
  const away = join(root, "in-a-drawer");
  renameSync(picked, away);
  const changeOn = async (date: number, on = server, by = client) => {
    await by.settings.update({ favourites: [`project:${date}`] });
    await on.setClock(day(12, date));
  };
  for (let date = 2; date <= 7; date += 1) await changeOn(date);
  expect((await status(client)).secondCopy).toMatchObject({
    problem: "The folder isn't there. Is its disk connected?",
    lateDays: null,
  });
  await changeOn(8);
  expect((await status(client)).secondCopy).toMatchObject({ lateDays: 7 });
  await server.stop();

  // Loom remembers it over a restart.
  const [again, client2] = await start(day(12, 9));
  await expect
    .poll(async () => (await status(client2)).secondCopy)
    .toMatchObject({
      folder: picked,
      problem: "The folder isn't there. Is its disk connected?",
      lateDays: 8,
    });

  // The disk comes back: the next look copies the newest one.
  renameSync(away, picked);
  await again.setClock(day(12, 9, 10));
  expect((await status(client2)).secondCopy).toMatchObject({ problem: null, lateDays: null });
  expect(backupsIn(picked).at(-1)).toBe(backupsIn(beside()).at(-1));
});

test("a folder where nothing new is due isn't late", async () => {
  const [server, client] = await start(day(12, 1));
  await client.backup.pickFolder({ folder: folder("other-disk") });
  await server.setClock(day(12, 30));
  expect((await status(client)).secondCopy).toMatchObject({ problem: null, lateDays: null });
  expect(daysIn(beside())).toEqual(["12-01"]);
});

test("a folder that can't hold the second copy is refused, with why", async () => {
  const [, client] = await start(day(12, 1));
  const pick = (path: string) => client.backup.pickFolder({ folder: path });
  await expect(pick("backups")).rejects.toMatchObject({
    code: "BAD_REQUEST",
    message: "Give the full path to the folder, not backups",
  });
  await expect(pick(join(root, "nowhere"))).rejects.toMatchObject({
    message: `There's no folder at ${join(root, "nowhere")}`,
  });
  await expect(pick(beside())).rejects.toMatchObject({
    message: "That is Loom's own folder. Pick one on another disk.",
  });
  expect(await status(client)).toMatchObject({ secondCopy: null });
});

test("every client sees a backup being made, and then its copy", async () => {
  const [, client] = await start(day(12, 1));
  await expect.poll(() => backupsIn(beside())).toHaveLength(1);
  await client.backup.pickFolder({ folder: folder("other-disk") });
  const seen: BackupStatus["doing"][] = [];
  const watching = (async () => {
    for await (const { data } of await client.backup.status()) {
      seen.push(data.doing);
      if (seen.includes("copying") && data.doing === null) return;
    }
  })();
  await expect.poll(() => seen).toEqual([null]);
  await client.backup.make();
  await watching;
  expect(seen).toEqual([null, "making", null, "copying", null]);
});

/** A folder with a `claude` in it that is the stand-in CLI. */
function standInClaude(): string {
  const bin = folder("bin");
  const script = fileURLToPath(
    new URL("../agents/claude/testing/fake-claude.mjs", import.meta.url),
  );
  const run = `#!/bin/sh\nexec '${process.execPath}' '${script}' "$@"\n`;
  writeFileSync(join(bin, "claude"), run, { mode: 0o755 });
  return bin;
}

// Windows finds only a real program on PATH, and the stand-in is a script.
test.skipIf(process.platform === "win32")(
  "an agent can't open the database, its secret, an Attachment or a backup, in either place, whatever its mode",
  async () => {
    const repo = await makeRepo("curious");
    undo.push(() => rmSync(dirname(repo), { recursive: true, force: true }));
    const [, client] = await start(day(12, 1), {
      args: ["--agent", "claude"],
      // Without a login shell, whose own `claude` would come first.
      env: { PATH: [standInClaude(), process.env.PATH].join(delimiter), SHELL: "/bin/false" },
    });
    const picked = folder("other-disk");
    await client.backup.pickFolder({ folder: picked });
    const [name] = backupsIn(picked);
    const project = await client.project.add({ path: repo });
    const reading = async (path: string) => {
      const { id } = await client.session.create({
        projectId: project.id,
        text: `shell cat ${path}`,
        permissionMode: "full-access",
      });
      const result = async () => {
        const { entries } = await snapshot(client.session.subscribe({ sessionId: id }));
        return entries.map(({ event }) => event).find((event) => event.type === "tool-result");
      };
      await expect.poll(result, { timeout: 10_000 }).toBeDefined();
      return (await result())!.isError ? "refused" : "read";
    };
    expect(await reading(join(dataDir, "loom.db"))).toBe("refused");
    expect(await reading(join(dataDir, "loom.db-wal"))).toBe("refused");
    expect(await reading(join(dataDir, "server.json"))).toBe("refused");
    expect(await reading(join(beside(), name!))).toBe("refused");
    expect(await reading(join(picked, name!))).toBe("refused");
    const attachment = "0".repeat(64);
    expect(await reading(join(dataDir, "attachments", attachment))).toBe("refused");
    expect(await reading(join(beside(), "loom-attachments", attachment))).toBe("refused");
    expect(await reading(join(picked, "loom-attachments", attachment))).toBe("refused");
    expect(await reading(join(picked, "holiday.jpg"))).toBe("read");

    // The copies in a folder picked before are no less Loom's.
    const next = folder("next-disk");
    await client.backup.pickFolder({ folder: next });
    expect(await reading(join(next, backupsIn(next)[0]!))).toBe("refused");
    expect(await reading(join(picked, name!))).toBe("refused");
    expect(await reading(join(picked, "loom-attachments", attachment))).toBe("refused");
    expect(await reading(join(picked, "holiday.jpg"))).toBe("read");
  },
);
