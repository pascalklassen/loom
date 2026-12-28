// The notes about the backups, which one thing may change while another does.

import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { readBackupState } from "./backup-state.ts";
import { backupsDir, BackupStore } from "./backup-store.ts";

let dataDir: string;
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-backup-store-"));
  mkdirSync(join(dataDir, backupsDir));
});
afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

const restored = { madeAt: 1, closed: 0, worktrees: [], damagedFile: null };

test("what the person dismisses stays dismissed when the notes change at the same time", async () => {
  const store = await BackupStore.open(dataDir);
  await store.noteRestored(restored, 2);
  await Promise.all([store.pickFolder("/disk", 3), store.forgetRestored(), store.copyIsGood(4)]);
  expect(store.state).toMatchObject({ folder: "/disk", restored: null });
  expect(await readBackupState(store.dir)).toEqual(store.state);
});

test("once it is closed, nothing still writes the notes", async () => {
  const store = await BackupStore.open(dataDir);
  await store.noteRestored(restored, 2);
  const late = store.forgetRestored();
  await store.close();
  const next = await BackupStore.open(dataDir);
  await next.noteRestored({ ...restored, closed: 1 }, 5);
  await late;
  await store.forgetRestored();
  expect((await readBackupState(store.dir)).restored).toMatchObject({ closed: 1 });
});
