// The pictures and files in the person's messages: taken in when a message is sent, and
// handed to the agent in the way its tools allow. An agent that opens files gets each
// as a copy it can read by its path (agent-copies.ts). One that doesn't gets what is in
// it with the message, as far as that fits, and its address for Loom's tools. A picture
// is shown to either, unless it is one the model doesn't take.

import { createReadStream } from "node:fs";
import {
  attachmentUrl,
  fileMention,
  imageMediaType,
  imageTypeOf,
  maxImageBytes,
  type MessageAttachment,
  type SentAttachment,
  type Session,
} from "@loom/contract";
import { t } from "@loom/language";
import { sizeInWords } from "@loom/pages";
import type { AgentImage, PromptFile } from "../agents/agent.ts";
import { AttachmentError, type Attachments } from "../attachments/attachments.ts";
import { headOf } from "../attachments/head-of.ts";
import { longestSide, pictureHeadBytes, pictureIn } from "../attachments/picture-in.ts";
import { textIn } from "../attachments/text-in.ts";
import { AgentCopies } from "./agent-copies.ts";

/** What the agent gets of a message. */
export interface ForAgent {
  text: string;
  images: AgentImage[];
  files: PromptFile[];
}

/** A PDF larger than this isn't put into a message. The model reads it whole, with every turn. */
const maxPdfBytes = 10 * 1024 * 1024;
/** Nor is a longer text. */
const maxTextBytes = 256 * 1024;
/** The model takes no more than this with one message. */
const maxTogetherBytes = 20 * 1024 * 1024;

export class MessageAttachments {
  readonly copies: AgentCopies;
  readonly #attachments: Pick<Attachments, "open" | "begin" | "add">;

  constructor(attachments: Pick<Attachments, "open" | "begin" | "add">, copiesDir: string) {
    this.#attachments = attachments;
    this.copies = new AgentCopies(copiesDir, attachments);
  }

  /** What each is, to be kept with its message. Throws for one that isn't here. */
  take(attachments: readonly MessageAttachment[]): Promise<SentAttachment[]> {
    return Promise.all(
      attachments.map(async ({ id, name }) => {
        const found = await this.#attachments.open(id);
        // New again, so that it stays until its message holds it.
        const { here } = found ? await this.#attachments.begin(id, found.size) : { here: false };
        if (!found || !here) {
          throw new AttachmentError(() => t("refused.files.notInLoom", { name }));
        }
        // It is served by its name, so one that isn't called a picture couldn't show.
        const picture = imageTypeOf(name) && pictureIn(await headOf(found.path, pictureHeadBytes));
        return {
          id,
          name,
          size: found.size,
          ...(picture ? { width: picture.width, height: picture.height } : {}),
        };
      }),
    );
  }

  /** Keeps pictures of a checkout, to go with a message. */
  async keep(pictures: readonly { name: string; path: string }[]): Promise<SentAttachment[]> {
    const kept: MessageAttachment[] = [];
    for (const { name, path } of pictures) {
      const { id } = await this.#attachments.add(name, createReadStream(path));
      kept.push({ id, name });
    }
    return this.take(kept);
  }

  /** What `session`'s agent gets of a message with these. */
  async forAgent(
    { id: sessionId, toolSet }: Pick<Session, "id" | "toolSet">,
    text: string,
    attachments: readonly SentAttachment[],
    { takesImages }: { takesImages: boolean },
  ): Promise<ForAgent> {
    const opensFiles = toolSet === "everything";
    const images: AgentImage[] = [];
    const files: PromptFile[] = [];
    /** The files it opens, each a line that has Claude Code read it. */
    const mentions: string[] = [];
    const named: string[] = [];
    let room = maxTogetherBytes;
    if (opensFiles) await this.copies.make(sessionId, attachments);
    for (const attachment of attachments) {
      const { name, size } = attachment;
      const found = await this.#attachments.open(attachment.id);
      const image =
        found && takesImages && size <= room ? await asImage(found.path, attachment) : null;
      const file =
        found && !image && !opensFiles && size <= room
          ? await asFile(found.path, attachment)
          : null;
      if (image || file) room -= size;
      if (image) images.push(image);
      if (file) files.push(file);
      const isPicture = attachment.width !== undefined;
      if (opensFiles && !isPicture)
        mentions.push(fileMention(this.copies.pathOf(sessionId, attachment)));
      else {
        const at = opensFiles
          ? this.copies.pathOf(sessionId, attachment)
          : attachmentUrl(attachment.id, name);
        const shown = image || file ? "" : ", not shown here";
        named.push(`- ${name.replaceAll(/\s+/g, " ")} (${sizeInWords(size)}${shown}): ${at}`);
      }
    }
    const about = opensFiles
      ? "The pictures with this message, as files:"
      : "The pictures and files with this message, by their addresses for Loom's tools:";
    return {
      text: [mentions.join("\n"), text, named.length > 0 ? `${about}\n${named.join("\n")}` : ""]
        .filter(Boolean)
        .join("\n\n"),
      images,
      files,
    };
  }
}

async function asImage(path: string, { size }: SentAttachment): Promise<AgentImage | null> {
  if (size > maxImageBytes) return null;
  const picture = pictureIn(await headOf(path, pictureHeadBytes));
  const { data: mediaType } = imageMediaType.safeParse(picture?.type);
  if (!mediaType || Math.max(picture!.width, picture!.height) > longestSide) return null;
  return { mediaType, data: (await headOf(path, size)).toString("base64") };
}

async function asFile(path: string, { name, size }: SentAttachment): Promise<PromptFile | null> {
  if (size === 0 || size > maxPdfBytes) return null;
  const isPdf = (await headOf(path, 5)).toString("latin1") === "%PDF-";
  if (isPdf) return { kind: "pdf", name, data: (await headOf(path, size)).toString("base64") };
  if (size > maxTextBytes) return null;
  const text = textIn(await headOf(path, size));
  return text === null ? null : { kind: "text", name, text };
}
