// The Attachments of the backups in one place: a single copy of each, in a folder
// beside them. A backup names the ones it needs, by the rows of its `attachments`
// table, and a copy leaves only when every backup in that place was read and none
// names it, whoever made it.

import { mkdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  attachmentPath,
  attachmentsIn,
  copyAttachment,
  isWhole,
  removeUnfinished,
  sizeOf,
} from "../attachments/attachment-files.ts";
import { readBackupFile, type BackupFile } from "./backup-files.ts";

/** The folder beside the backups, in Loom's own place and in the person's folder alike. */
export const sharedAttachmentsDir = "loom-attachments";

/** Copies this young stay in any case: another Loom may be about to name them in a backup of its own. */
const newMs = 2 * 24 * 60 * 60_000;

/** The Attachments these backups name, by id with their size, and whether each backup could be read. */
export function attachmentsNamed(place: string, backups: readonly BackupFile[]) {
  const named = new Map<string, number>();
  let all = true;
  for (const { name } of backups) {
    try {
      for (const { id, size } of readBackupFile(join(place, name), attachmentRows)) {
        named.set(id, size);
      }
    } catch (error) {
      console.error(`[backups] ${name} in ${place} doesn't say which Attachments it needs:`, error);
      all = false;
    }
  }
  return { named, all };
}

function attachmentRows(db: DatabaseSync): { id: string; size: number }[] {
  // One from before there were any has no such table.
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'attachments'").get()) return [];
  return db.prepare("SELECT id, size FROM attachments").all() as { id: string; size: number }[];
}

/** A copy is read once in so many days, so that one that spoiled is replaced while another is good. */
const readEveryDays = 30;
const isToBeRead = (id: string, now: number): boolean =>
  (Number.parseInt(id.slice(0, 8), 16) - Math.floor(now / (24 * 60 * 60_000))) % readEveryDays ===
  0;

/**
 * Sees to it that the copies in `place` are all there and good. One that no source has
 * whole stays out: the Page says so. Throws when the place can't take them.
 */
export async function copyAttachmentsTo(
  place: string,
  named: ReadonlyMap<string, number>,
  sources: readonly string[],
  now: number,
  isStopped: () => boolean,
): Promise<void> {
  const folder = join(place, sharedAttachmentsDir);
  const there = new Set(await attachmentsIn(folder));
  for (const [id, size] of named) {
    if (isStopped()) return;
    const isGood =
      there.has(id) &&
      (await sizeOf(folder, id)) === size &&
      (!isToBeRead(id, now) || (await isWhole(attachmentPath(folder, id), id)));
    if (isGood) continue;
    await mkdir(folder, { recursive: true });
    await copyAttachment(id, sources, folder);
  }
}

/**
 * Removes the copies that no backup in `place` names any more. Answers whether that
 * was all of them: one that is too young stays for now.
 */
export async function thinOutAttachments(
  place: string,
  named: ReadonlyMap<string, number>,
  now: number,
): Promise<boolean> {
  const folder = join(place, sharedAttachmentsDir);
  let all = true;
  await removeUnfinished(folder, now - newMs);
  for (const id of await attachmentsIn(folder)) {
    if (named.has(id)) continue;
    const path = attachmentPath(folder, id);
    const info = await stat(path).catch(() => null);
    if (info && now - info.mtimeMs > newMs) await rm(path, { force: true });
    else if (info) all = false;
  }
  return all;
}
