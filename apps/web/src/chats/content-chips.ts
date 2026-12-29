// Files from the person's computer as what is in them, for a chat whose agent opens
// no files: an image, a PDF, or text.

import {
  fileWeight,
  imageMediaType,
  imageMediaTypeOf,
  maxImageBytes,
  maxMessageFilesBytes,
  maxPdfBytes,
  maxTextFileBytes,
} from "@loom/contract";
import { toast } from "@loom/ui/components/sonner";
import { useComposerStore } from "./composer-store.ts";
import { bringsContent, chipLabel, type ContextChip } from "./context-chips.ts";

/** At the top, since the message box the file was for is where the others show. */
const sayRefused = (why: string) => toast.error(why, { position: "top-right" });

/**
 * What is in each file, to go with the message beside what the composer holds
 * already. One that can't be taken says why and is left out.
 */
export async function chipsOfContent(
  files: readonly File[],
  beside: readonly ContextChip[],
): Promise<ContextChip[]> {
  let room = maxMessageFilesBytes - beside.reduce((sum, chip) => sum + weightOf(chip), 0);
  const chips = await taken(files, chipOfContent);
  return chips.filter((chip) => {
    const weight = weightOf(chip);
    if (weight > room) {
      const most = megabytes(maxMessageFilesBytes);
      sayRefused(`${chipLabel(chip)} doesn't fit: a message takes ${most} of files`);
      return false;
    }
    room -= weight;
    return true;
  });
}

/**
 * Makes what a composer holds what a chat that opens no files takes: a file of the
 * person's computer is read now, and what only a repository has is taken off.
 */
export async function readIntoComposer(key: string): Promise<void> {
  const { chips, replaceChips } = useComposerStore.getState();
  const held = chips[key] ?? [];
  const others = held.filter((chip) => !bringsContent(chip));
  const files = others.flatMap((chip) => {
    if (chip.kind === "attached" && chip.file) return [chip.file];
    sayRefused(`${chipLabel(chip)} is left out: this Project has no repository`);
    return [];
  });
  replaceChips(key, others, await chipsOfContent(files, held));
}

/** How much of a message a chip takes. */
function weightOf(chip: ContextChip): number {
  if (chip.kind === "picture") return fileWeight(chip);
  return chip.kind === "content" ? fileWeight(chip.file) : 0;
}

/** The chips of the files that can be taken; each other one says why it isn't. */
export async function taken(
  files: readonly File[],
  chipOf: (file: File) => Promise<ContextChip>,
): Promise<ContextChip[]> {
  const chips = await Promise.all(
    files.map(async (file): Promise<ContextChip | null> => {
      try {
        return await chipOf(file);
      } catch (error) {
        sayRefused(error instanceof Error ? error.message : `Couldn't add ${file.name}`);
        return null;
      }
    }),
  );
  return chips.filter((chip) => chip !== null);
}

/** An image goes as one, from a chat of either kind; null for any other file. */
export async function pictureOf(file: File): Promise<ContextChip | null> {
  const known = imageMediaType.safeParse(file.type);
  const mediaType = known.success ? known.data : imageMediaTypeOf(file.name);
  if (!mediaType) return null;
  if (file.size > maxImageBytes) {
    throw new Error(`${file.name} is larger than ${megabytes(maxImageBytes)}, too large to send`);
  }
  return { kind: "picture", name: file.name, mediaType, data: base64(await file.arrayBuffer()) };
}

/** How much of a file shows whether it is text: a NUL there makes it none. */
const sniffBytes = 8000;

async function chipOfContent(file: File): Promise<ContextChip> {
  const picture = await pictureOf(file);
  if (picture) return picture;
  const { name } = file;
  if (file.size === 0) throw new Error(`${name} is empty`);
  const start = new Uint8Array(await file.slice(0, sniffBytes).arrayBuffer());
  if (new TextDecoder("latin1").decode(start.subarray(0, 5)) === "%PDF-") {
    if (file.size > maxPdfBytes) {
      throw new Error(`${name} is larger than ${megabytes(maxPdfBytes)}, too large to send`);
    }
    return {
      kind: "content",
      file: { kind: "pdf", name, data: base64(await file.arrayBuffer()) },
    };
  }
  if (start.includes(0)) {
    throw new Error(`Claude can't read ${name} in this chat. It takes images, PDFs and text.`);
  }
  if (file.size > maxTextFileBytes) {
    throw new Error(`${name} is longer than ${maxTextFileBytes / 1024} KB, too long to send`);
  }
  return { kind: "content", file: { kind: "text", name, text: textIn(await file.arrayBuffer()) } };
}

/** Text as it was meant: UTF-8, or else what older programs on Windows write. */
function textIn(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export function base64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(binary);
}

export function megabytes(bytes: number): string {
  return `${bytes / (1024 * 1024)} MB`;
}
