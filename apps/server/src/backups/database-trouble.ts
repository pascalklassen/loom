// Whether Loom can start with its database. It must not start empty by
// accident: when the database is damaged, or gone although there are backups,
// Loom opens on a page that says so and offers the newest backup that opens.

import { statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { DatabaseTrouble } from "@loom/contract";
import { t } from "@loom/language";
import { databaseFile } from "../db/stores.ts";
import { inWords, isDamage } from "./backup-error.ts";
import { checkBackupFile, isNewerBackup } from "./backup-files.ts";
import type { BackupStore } from "./backup-store.ts";
import { inKeptLanguage } from "../settings/kept-language.ts";
import { SpokenError } from "../settings/spoken-error.ts";

/** What Loom reads to open at all; damage elsewhere shows when the next backup is made. */
const readAtStart = ["projects", "settings", "devices", "worktrees", "workspaces", "sessions"];

/** What is wrong with the database, or null. */
export async function findTrouble(
  dataDir: string,
  store: BackupStore,
): Promise<DatabaseTrouble | null> {
  const path = join(dataDir, databaseFile);
  const size = statSync(path, { throwIfNoEntry: false })?.size;
  // The folder for second copies counts too: its disk may only be away.
  const hadOne = store.backups.length > 0 || store.state.folder !== null;
  if (size === undefined) return hadOne ? describeTrouble(dataDir, store, null) : null;
  try {
    const holdsSomething = readThrough(path);
    if (holdsSomething || !hadOne) return null;
  } catch (error) {
    if (!isDamage(error)) throw error;
    return describeTrouble(dataDir, store, error);
  }
  return describeTrouble(dataDir, store, new SpokenError(() => t("server.backups.nothingIn")));
}

/** Reads what Loom starts with. False when none of it is there. Throws what SQLite says. */
function readThrough(path: string): boolean {
  const db = new DatabaseSync(path);
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
    const names = new Set(tables.map(({ name }) => String(name)));
    for (const table of readAtStart) {
      if (!names.has(table)) continue;
      const rows = db.prepare(`SELECT * FROM ${table}`).iterate();
      while (!rows.next().done);
    }
    return names.has("projects");
  } finally {
    db.close();
  }
}

/** The trouble in words, with the newest backup that opens. `damage` is null when the file is gone. */
export async function describeTrouble(
  dataDir: string,
  store: BackupStore,
  damage: unknown,
): Promise<DatabaseTrouble> {
  const { backups, problem } = await store.list();
  let newer = false;
  let offer: DatabaseTrouble["offer"] = null;
  for (const { name, madeAt, size } of backups) {
    let opens = false;
    for (const path of store.pathsOf(name)) {
      try {
        if (isNewerBackup(path)) {
          newer = true;
          continue;
        }
        await checkBackupFile(path);
        opens = true;
        break;
      } catch (error) {
        console.error(`[backups] ${path} doesn't open:`, error);
      }
    }
    if (!opens) continue;
    offer = { name, madeAt, size };
    break;
  }
  const noOffer = () => {
    const why = newer
      ? t("server.backups.allNewer")
      : backups.length > 0
        ? t("server.backups.noneOpens")
        : t("server.backups.noneFound");
    return [why, problem?.()].filter(Boolean).join(" ");
  };
  return {
    kind: damage === null ? "missing" : "damaged",
    file: join(dataDir, databaseFile),
    why: damage === null ? null : inKeptLanguage(dataDir, () => inSentence(damage)),
    offer,
    noOffer: offer ? null : inKeptLanguage(dataDir, noOffer),
  };
}

function inSentence(error: unknown): string {
  const words = inWords(error);
  return words.charAt(0).toUpperCase() + words.slice(1);
}
