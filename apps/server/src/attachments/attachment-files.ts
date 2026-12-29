// Attachments as files: in the data folder, and once more beside the backups of
// each place. A file is called by the hash of its content and never changes, so
// one that doesn't hash to its name is damaged. Nothing else in such a folder is
// Loom's to touch.

import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { copyFileAtomic, tempPathPrefix } from "../atomic-file.ts";
import { hashOfFile } from "../file-hash.ts";

/** Where they lie in the data folder. */
export const attachmentsDir = "attachments";

const isId = (name: string): boolean => /^[0-9a-f]{64}$/.test(name);
/** What a crash can leave: a part of one on its way in, or a copy cut off. */
const isUnfinished = (name: string): boolean => /^\.[0-9a-f]{64}\./.test(name);

export const attachmentPath = (folder: string, id: string): string => join(folder, id);

/** The ones on their way in are beside the others, so a finished one only changes its name. */
export const arrivingPath = (folder: string, id: string): string =>
  `${tempPathPrefix(attachmentPath(folder, id))}arriving`;

/** Which are in a folder, whatever state they are in. None when there is no folder; throws when it can't be read. */
export async function attachmentsIn(folder: string): Promise<string[]> {
  return (await namesIn(folder)).filter(isId);
}

async function namesIn(folder: string): Promise<string[]> {
  try {
    return await readdir(folder);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export const sizeOf = async (folder: string, id: string): Promise<number | null> =>
  (await stat(attachmentPath(folder, id)).catch(() => null))?.size ?? null;

/** Whether the file at `path` is there and is this Attachment. */
export async function isWhole(path: string, id: string): Promise<boolean> {
  try {
    return (await hashOfFile(path)) === id;
  } catch {
    return false;
  }
}

class DamagedAttachmentError extends Error {}

/**
 * Copies one from the first of `sources` that has it whole. False when none does;
 * throws when `folder` can't take it, a full disk say.
 */
export async function copyAttachment(
  id: string,
  sources: readonly string[],
  folder: string,
): Promise<boolean> {
  for (const source of sources) {
    if (source === folder || (await sizeOf(source, id)) === null) continue;
    try {
      await copyFileAtomic(attachmentPath(source, id), attachmentPath(folder, id), async (copy) => {
        if (!(await isWhole(copy, id))) throw new DamagedAttachmentError();
      });
      return true;
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      // It went meanwhile, or its disk can't read it.
      if (error instanceof DamagedAttachmentError || code === "ENOENT" || code === "EIO") continue;
      throw error;
    }
  }
  return false;
}

/** Removes what a crash left unfinished in a folder before `before`. */
export async function removeUnfinished(folder: string, before: number): Promise<void> {
  for (const name of await namesIn(folder)) {
    if (!isUnfinished(name)) continue;
    const path = join(folder, name);
    const info = await stat(path).catch(() => null);
    if (info && info.mtimeMs < before) await rm(path, { force: true }).catch(() => {});
  }
}
