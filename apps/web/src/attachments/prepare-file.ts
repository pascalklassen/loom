// A file from this device, ready to go into a Page: a picture at the size it is sent
// in, and the hash that names either from now on. Nothing has been sent yet.

import { attachmentTooLarge, imageTypeOf, maxAttachmentBytes } from "@loom/contract";
import type { FileAttrs, PictureAttrs } from "@loom/pages";
import { readyPicture } from "./scale-picture.ts";

/** Why one isn't added, in a sentence for the person. */
export class NotAddedError extends Error {}

export type PreparedFile =
  | { type: "picture"; file: Blob; attrs: Omit<PictureAttrs, "shown" | "caption"> }
  | { type: "file"; file: Blob; attrs: FileAttrs };

export async function prepareFile(given: File): Promise<PreparedFile> {
  // A letter that is only half there has no place in an address.
  const name = given.name.toWellFormed() || "File";
  // A picture may be small enough once it is drawn anew.
  const mayShrink = imageTypeOf(name) !== null || given.type.startsWith("image/");
  if (!mayShrink) refuseLarge(given, name);
  let picture;
  try {
    picture = await readyPicture(given, name);
  } catch {
    // Sent as it is it would take along what nobody sees in it.
    throw new NotAddedError(`${name} wasn't added: this browser couldn't make it smaller.`);
  }
  const file = picture?.file ?? given;
  refuseLarge(file, name);
  const attrs = { id: await hashOf(file, name), name: picture?.name ?? name, size: file.size };
  if (!picture) return { type: "file", file, attrs };
  const { width, height } = picture;
  return { type: "picture", file, attrs: { ...attrs, width, height } };
}

function refuseLarge(file: Blob, name: string): void {
  if (file.size > maxAttachmentBytes) throw new NotAddedError(attachmentTooLarge(name));
}

async function hashOf(file: Blob, name: string): Promise<string> {
  // A folder can be dropped too, and a file can be gone by now.
  const bytes = await file.arrayBuffer().catch(() => {
    throw new NotAddedError(`${name} wasn't added: it can't be read.`);
  });
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...hash].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
