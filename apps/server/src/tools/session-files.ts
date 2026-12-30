// Where a file comes from that an agent puts into a Page, or makes rows of: from its Session's own
// Worktree, or from a message of the person's in that Session
// (docs/adr/0007-agents-see-one-project.md). Never from an address of the web:
// asking for one could carry out what a Page says. And never from anywhere else on
// this computer: what an agent asks for here, it asks for without the person's leave.

import { constants } from "node:fs";
import { open, readFile, realpath, stat, type FileHandle } from "node:fs/promises";
import { basename, dirname, isAbsolute, normalize, relative } from "node:path";
import {
  attachmentIdFrom,
  attachmentNameFrom,
  attachmentTooLarge,
  fileMention,
  imageTypeOf,
  maxAttachmentBytes,
  type SentAttachment,
  type Session,
} from "@loom/contract";
import type { NewAttachment } from "@loom/pages/markdown";
import type { OffLimits } from "../agents/agent.ts";
import { ToolRefusal } from "../agents/agent-tool.ts";
import { isOffLimits } from "../agents/off-limits.ts";
import { AttachmentError, type Attachments } from "../attachments/attachments.ts";
import { headOf } from "../attachments/head-of.ts";
import { pictureHeadBytes, pictureIn, type PictureInside } from "../attachments/picture-in.ts";
import { insideCheckout, isOutside } from "../files/checkout-path.ts";
import type { Uploads } from "../files/uploads.ts";
import { isInsideOrSame } from "../paths.ts";
import { WorkspaceError } from "../workspaces/workspace-error.ts";
import type { Known } from "./known-pages.ts";
import type { Sight } from "./sight.ts";

export interface SessionFilesOptions {
  session: () => Session | undefined;
  /** The Worktree of an open Workspace; throws a `WorkspaceError` that says why there is none. */
  worktree: (workspaceId: string) => string;
  message: MessageFiles;
  offLimits: () => readonly OffLimits[];
  attachments: Pick<Attachments, "add" | "open">;
  sight: Pick<Sight, "holdsAttachment">;
  known: Pick<Known, "hasSeen" | "brought">;
}

/** The pictures and files that came with the person's messages in one Session. */
export interface MessageFiles {
  /** By its id; undefined when none is that. */
  attachment: (id: string) => SentAttachment | undefined;
  /** By the path of the copy the agent has of it. */
  attachmentAt: (path: string) => SentAttachment | undefined;
  /** Where the file is that a message names as `path`, and the folder it lies in; null when none does. */
  file: (path: string) => { path: string; root: string } | null;
}

export interface MessageFilesOptions {
  /** What went with the Session's messages. */
  sent: () => readonly SentAttachment[];
  /** Where the agent's copy of one lies. */
  copyOf: (attachment: SentAttachment) => string;
  uploads: Pick<Uploads, "has">;
  hasSaid: (words: string) => boolean;
}

/**
 * A message has Attachments. Older ones name a file dropped on them in a browser by
 * its path in `uploads/` (`fileMention`), and a chat may still know it by
 * that. A file of the person's disk that their words name is none of them.
 */
export const messageFiles = ({
  sent,
  copyOf,
  uploads,
  hasSaid,
}: MessageFilesOptions): MessageFiles => ({
  attachment: (id) => sent().find((each) => each.id === id),
  attachmentAt: (path) => sent().find((each) => copyOf(each) === normalize(path)),
  file: (path) =>
    uploads.has(path) && hasSaid(fileMention(path)) ? { path, root: dirname(path) } : null,
});

/** Anything with a scheme, `file:` and `data:` too; one letter is a disk of Windows'. */
const isAddress = (source: string) => /^(?:[a-z][a-z0-9+.-]+:|\/\/|\\\\)/i.test(source);

export class SessionFiles {
  readonly #has: SessionFilesOptions;

  constructor(options: SessionFilesOptions) {
    this.#has = options;
  }

  /** The Attachment that a line of the agent's Markdown asks for by its source; kept, if it is new. */
  async bring(source: string): Promise<NewAttachment> {
    const id = attachmentIdFrom(source);
    if (id !== null) return this.#known(id, attachmentNameFrom(source) ?? "File");
    if (isAddress(source)) {
      throw new ToolRefusal(
        "A picture or a file can't come from a web address. Place one from this chat's Worktree or from the person's message by its path, or write a link: [words](https://…).",
      );
    }
    const sent = spellingsOf(source).map(this.#has.message.attachmentAt).find(Boolean);
    if (sent) return this.#known(sent.id, sent.name);
    const { name, path, root } = await this.#find(source);
    const file = await opened(path, root, name);
    try {
      const chunks = file.createReadStream({ start: 0, autoClose: false });
      const added = await this.#has.attachments.add(name, chunks as AsyncIterable<Uint8Array>);
      this.#has.known.brought(added.id);
      return await this.#described(added.id, name, added.size);
    } catch (error) {
      if (error instanceof AttachmentError) throw new ToolRefusal(error.message);
      throw error;
    } finally {
      await file.close();
    }
  }

  /** All that is in such a file, for a tool that reads it and keeps none of it. */
  async contents(source: string, most: number): Promise<{ name: string; bytes: Uint8Array }> {
    const sent = spellingsOf(source).map(this.#has.message.attachmentAt).find(Boolean);
    const id = sent?.id ?? attachmentIdFrom(source);
    if (id !== null) {
      const name = sent?.name ?? attachmentNameFrom(source) ?? "File";
      const found = await this.#seen(id, name);
      if (found.size > most) throw tooLargeToRead(name, most);
      return { name, bytes: await readFile(found.path) };
    }
    if (isAddress(source)) {
      throw new ToolRefusal(
        "A file can't come from a web address. Name one in this chat's Worktree or from the person's message by its path.",
      );
    }
    const { name, path, root } = await this.#find(source);
    const file = await opened(path, root, name);
    try {
      // It may grow while it is read, so its size is no limit by itself.
      const bytes = Buffer.alloc(most + 1);
      let have = 0;
      for (;;) {
        const { bytesRead } = await file.read(bytes, have, bytes.length - have);
        have += bytesRead;
        if (have > most) throw tooLargeToRead(name, most);
        if (bytesRead === 0) return { name, bytes: bytes.subarray(0, have) };
      }
    } finally {
      await file.close();
    }
  }

  /** Refuses Attachments the Session has never seen, by whatever text of the agent's names them. */
  refuseUnseen(text: string): void {
    for (const [, id = ""] of text.matchAll(/\/attachments\/([0-9a-f]{64})(?![0-9a-f])/g)) {
      if (this.#sees(id)) continue;
      throw new ToolRefusal(
        "This chat has seen no picture or file at one of these addresses. Copy its line from a Page as read gives it.",
      );
    }
  }

  #sees(id: string): boolean {
    const { known, message, sight } = this.#has;
    return known.hasSeen(id) || message.attachment(id) !== undefined || sight.holdsAttachment(id);
  }

  async #known(id: string, name: string): Promise<NewAttachment> {
    return this.#described(id, name, (await this.#seen(id, name)).size);
  }

  /** Where one lies that the Session sees. */
  async #seen(id: string, name: string): Promise<{ path: string; size: number }> {
    const found = this.#sees(id) ? await this.#has.attachments.open(id) : null;
    if (!found) throw new ToolRefusal(`This chat sees no picture or file at ${name}'s address.`);
    return found;
  }

  async #described(id: string, name: string, size: number): Promise<NewAttachment> {
    // It is served by its name, so one that isn't called a picture couldn't show.
    const picture = imageTypeOf(name) ? await this.#picture(id) : null;
    return {
      id,
      name,
      size,
      ...(picture ? { width: picture.width, height: picture.height } : {}),
    };
  }

  async #picture(id: string): Promise<PictureInside | null> {
    const found = await this.#has.attachments.open(id);
    return found && pictureIn(await headOf(found.path, pictureHeadBytes));
  }

  /** Where the file is that the agent means, what it calls it, and the folder it may not lie outside of. */
  async #find(source: string): Promise<{ name: string; path: string; root: string }> {
    const { session, worktree, message, offLimits } = this.#has;
    const written = spellingsOf(source);
    for (const path of written) {
      const sent = message.file(path);
      if (!sent) continue;
      const root = await realpath(sent.root).catch(() => sent.root);
      return { name: nameOf(path), path: sent.path, root };
    }
    const workspaceId = session()?.workspaceId;
    if (!workspaceId) {
      throw new ToolRefusal(
        "This chat has no Worktree, so it can only use a file the person sent with a message here, by the address or the path the message gives.",
      );
    }
    try {
      const root = worktree(workspaceId);
      for (const path of written) {
        const within = isAbsolute(path) && isInsideOrSame(root, path) ? relative(root, path) : path;
        const real = await insideCheckout(root, within);
        if (real === null) continue;
        if (isOffLimits(await followed(offLimits()), real)) break;
        return { name: nameOf(path), path: real, root: await realpath(root) };
      }
    } catch (error) {
      if (isOutside(error)) {
        throw new ToolRefusal(
          "Only a file inside this chat's Worktree can be used, or one the person attached to a message here.",
        );
      }
      if (error instanceof WorkspaceError) throw new ToolRefusal(error.message);
      throw error;
    }
    throw new ToolRefusal(
      `There's no file ${JSON.stringify(source)} in this chat's Worktree, nor in a message here. To write such a line as words, put it in code.`,
    );
  }
}

const tooLargeToRead = (name: string, most: number) =>
  new ToolRefusal(
    `${JSON.stringify(name)} is too large. This takes up to ${Math.round(most / 1024 / 1024)} MB.`,
  );

const nameOf = (path: string) => basename(path).toWellFormed();

/** Opens a file for reading, once it is sure that it is a file, not too large, and still where it was. */
async function opened(path: string, root: string, name: string): Promise<FileHandle> {
  const isGone = () => new ToolRefusal(`${JSON.stringify(name)} can't be read.`);
  // Neither following a link nor waiting on a pipe that was put there meanwhile.
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const file = await open(path, flags).catch(() => {
    throw isGone();
  });
  try {
    const info = await file.stat();
    if (!info.isFile()) throw new ToolRefusal(`${JSON.stringify(name)} isn't a file.`);
    if (info.size > maxAttachmentBytes) throw new ToolRefusal(attachmentTooLarge(name));
    // A folder on the way may have become a link since: what is open has to be what lies inside.
    const real = await realpath(path).catch(() => null);
    const there = real === null ? null : await stat(real).catch(() => null);
    const isSame = there?.ino === info.ino && there.dev === info.dev;
    if (real === null || !isInsideOrSame(root, real) || !isSame) throw isGone();
    return file;
  } catch (error) {
    await file.close();
    throw error;
  }
}

/** The same folders, with their links followed as the file's are. */
const followed = (offLimits: readonly OffLimits[]): Promise<OffLimits[]> =>
  Promise.all(
    offLimits.map(async ({ folder, files }) => ({
      folder: await realpath(folder).catch(() => folder),
      files,
    })),
  );

/** An agent may write a space in a path as "%20", as an address has it. */
const spellingsOf = (source: string): string[] => [...new Set([source, unescaped(source)])];

function unescaped(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}
