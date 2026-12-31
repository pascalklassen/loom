// Attachments: the pictures and other files in Pages (and later in chats). Loom
// keeps each one once, named by the hash of its content, in a folder beside its
// database (docs/adr/0008-pages-live-in-looms-database.md). One comes in by plain
// HTTP requests, a part at a time, and is served the same way; what is said about
// them goes over the contract.

import { z } from "zod";
import { defineContract, procedure } from "./procedure.ts";
import { imageTypeOf } from "./prompt-image.ts";

/** The SHA-256 of its content, in hex. */
export const attachmentId = z.string().regex(/^[0-9a-f]{64}$/);

/** One Attachment can be this large. */
export const maxAttachmentBytes = 100 * 1024 * 1024;

/** What the person reads about one that is larger. */
export const attachmentTooLarge = (name: string): string =>
  `${name} is too large. The limit is 100 MB.`;

/** One request carries at most this much of one. */
export const maxAttachmentPartBytes = 4 * 1024 * 1024;

/**
 * Whether Loom has one: `here`; `unsent` when it never arrived from the device it
 * was added on; or `missing`, when it was here, is gone or damaged, and no backup
 * has it.
 */
export const attachmentState = z.enum(["here", "unsent", "missing"]);
export type AttachmentState = z.infer<typeof attachmentState>;

/** How far one is on its way in: the bytes that are here, and whether that is all, checked. */
export const attachmentArrival = z.object({
  have: z.int().nonnegative(),
  here: z.boolean(),
});
export type AttachmentArrival = z.infer<typeof attachmentArrival>;

/** A picture fetched from a website, as a Page or a message holds it. */
export const fetchedPicture = z.object({
  id: attachmentId,
  /** With the ending of what it is inside. */
  name: z.string().min(1),
  size: z.int().nonnegative(),
  /** In pixels. */
  width: z.int().positive(),
  height: z.int().positive(),
});
export type FetchedPicture = z.infer<typeof fetchedPicture>;

export const attachmentContract = defineContract({
  /** Whether Loom has each. A damaged or missing one is put back from a backup first. */
  states: procedure({ permission: "read", callers: ["person"] })
    .input(z.object({ ids: z.array(attachmentId).max(1000) }))
    .output(z.array(z.object({ id: attachmentId, state: attachmentState }))),
  /**
   * Asks to send one of `size` bytes. The answer says from where to go on
   * (`attachmentPartUrl`), or that it is here already. BAD_REQUEST for one over
   * `maxAttachmentBytes`.
   */
  begin: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ id: attachmentId, size: z.int().nonnegative() }))
    .output(attachmentArrival),
  /**
   * Has Loom fetch its own copy of a picture on a website. Only for what the person
   * pastes from elsewhere, never for an address that comes from Loom itself, which an
   * agent may have written (docs/adr/0007-agents-see-one-project.md). Null when there is
   * none to be had: the answer doesn't say why, as it would tell of what is there.
   */
  fetchPicture: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ address: z.string().min(1).max(8000) }))
    .output(z.object({ picture: fetchedPicture.nullable() })),
});

/** Where Attachments are served from, and sent to: the server's own origin. */
export const attachmentRoute = "/attachments";

/** The address of one, under a name. The name says what it is served as, and what it is saved as. */
export function attachmentUrl(id: string, name: string, options: { save?: boolean } = {}): string {
  return `${attachmentRoute}/${id}/${encodeURIComponent(name)}${options.save ? "?save" : ""}`;
}

/** Which Attachment an address of `attachmentUrl` leads to; null for any other address. */
export const attachmentIdFrom = (address: string): string | null =>
  /^(?:https?:\/\/[^/\s]+)?\/attachments\/([0-9a-f]{64})(?:[/?#]\S*)?$/.exec(address.trim())?.[1] ??
  null;

/** The most letters of a name that a value of a Property keeps. */
const longestHeldName = 255;

/**
 * An Attachment as a row holds it for a Property of files: its id, "/" and its name, in one
 * text (docs/adr/0021). `heldFile` makes one, and `fileHeld` reads it.
 */
export const heldFileText = z
  .string()
  .regex(/^[0-9a-f]{64}\/[^\n\r]+$/)
  .max(65 + longestHeldName);

export interface HeldFile {
  id: string;
  /** With the ending that says what it is. */
  name: string;
}

export function heldFile({ id, name }: HeldFile): string {
  // Of one that is too long the end stays, which says what kind of file it is.
  const said = name.replaceAll(/\s+/g, " ").trim().slice(-longestHeldName).toWellFormed();
  return `${id}/${said || "File"}`;
}

/** Null for a text that is no file. */
export const fileHeld = (text: string): HeldFile | null =>
  heldFileText.safeParse(text).success ? { id: text.slice(0, 64), name: text.slice(65) } : null;

/** The name in such an address; null when it has none. */
export function attachmentNameFrom(address: string): string | null {
  const [, name] = /\/attachments\/[0-9a-f]{64}\/([^/?#\s]+)/.exec(address) ?? [];
  if (name === undefined) return null;
  try {
    return decodeURIComponent(name);
  } catch {
    return null;
  }
}

/**
 * Where the bytes from `at` on go, by POST with nothing else in the body. Answers
 * with an `attachmentArrival`, also (409) when Loom has another number of them.
 */
export function attachmentPartUrl(id: string, { size, at }: { size: number; at: number }): string {
  return `${attachmentRoute}/${id}?size=${size}&at=${at}`;
}

/** Whether a file by this name opens in the browser. What isn't a PDF or a picture is only saved. */
export const isPdf = (name: string): boolean => /\.pdf$/i.test(name);

/** What a browser may play, by the ending of its name; whether it can is up to what is inside. */
const played: Readonly<Record<string, string>> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  ogv: "video/ogg",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  flac: "audio/flac",
};
const playedAs = (name: string): string | undefined =>
  played[/\.([a-z0-9]+)$/i.exec(name)?.[1]!.toLowerCase() ?? ""];

/** Whether a file by this name is a video or a sound; null for any other. */
export function playsAs(name: string): "video" | "sound" | null {
  const type = playedAs(name);
  if (!type) return null;
  return type.startsWith("video") ? "video" : "sound";
}

/**
 * What an Attachment by this name is served as, and whether it may show when it is
 * opened on its own. Whatever isn't listed is bytes to save, a website above all.
 * An SVG shows inside a Page, where it can run nothing, and is saved otherwise, as is a video.
 */
export function attachmentServedAs(name: string): { type: string; opens: boolean } {
  if (isPdf(name)) return { type: "application/pdf", opens: true };
  const type = imageTypeOf(name);
  if (type) return { type, opens: type !== "image/svg+xml" };
  return { type: playedAs(name) ?? "application/octet-stream", opens: false };
}
