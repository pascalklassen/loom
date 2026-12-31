// Claude's Read of one picture or file, in a Page or in a message of the person's: a picture as a picture, a PDF and
// a text file as their text, and of anything else its name and size.

import {
  attachmentIdFrom,
  imageMediaType,
  maxImageBytes,
  pageAddressOf,
  pageTitle,
  type HeldFile,
  type ImageMediaType,
  type Page,
} from "@loom/contract";
import { attachmentOf, sizeInWords, type FileAttrs, type PictureAttrs } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import type { AgentImage } from "../agents/agent.ts";
import { ToolRefusal, type ToolAnswer } from "../agents/agent-tool.ts";
import type { AttachmentText } from "../attachments/attachment-texts.ts";
import { headOf } from "../attachments/head-of.ts";
import { longestSide, pictureHeadBytes, pictureIn } from "../attachments/picture-in.ts";
import { textIn } from "../attachments/text-in.ts";
import { inParts } from "../text-parts.ts";
import { asContent } from "./content.ts";
import type { MessageFiles } from "./session-files.ts";
import type { SessionTools } from "./session-tools.ts";

/** So much of a text file is read, some two hundred parts. */
const textFileBytes = 4 * 1024 * 1024;
/** So long is a PDF waited for whose text is still being taken out; one alone takes a minute at most. */
const waitMs = 75_000;

/** What one says, or why it can't be read; the words are Loom's own. */
interface Inside {
  /** What Loom says of it, before what it says itself. */
  about: string;
  text?: { part: string | undefined; parts: number; cut: boolean };
  image?: AgentImage;
}

export async function readAttachment(
  { attachments, texts }: Pick<SessionTools, "attachments" | "texts">,
  { of, attachment, part }: { of: InPage | MessageFiles; attachment: string; part: number },
): Promise<ToolAnswer> {
  const page = "page" in of ? of.page : null;
  const file = "page" in of ? inPage(of, attachment) : inMessage(of, attachment);
  if (!file) {
    throw new ToolRefusal(
      page
        ? "There's no picture or file at that address in this Page. Give its address as read shows it in the Page's text."
        : "No message of the person's in this chat came with that. For a picture or a file of a Page, name the Page too.",
    );
  }
  const found = await attachments.open(file.id);
  if (!found) {
    const [stands] = await attachments.states([file.id]);
    throw new ToolRefusal(
      stands?.state === "missing"
        ? "Loom no longer has this file: it is missing, and no backup has it."
        : "This file hasn't arrived in Loom yet: the device it was added on still has to send it.",
    );
  }
  const { about, text, image } = (await asPicture(found.path, found.size)) ??
    (await asPdf(texts, file.id, part)) ??
    (await asTextFile(found.path, found.size, part)) ?? {
      about: "Loom can't read this kind of file, so its name and size are all there is.",
    };
  if (text && text.part === undefined) {
    throw new ToolRefusal(
      text.parts === 1 ? "It has only one part." : `It has only ${text.parts} parts.`,
    );
  }
  const head = [
    page ? `From the Page ${pageAddressOf(page.id)}.` : "From a message of the person's.",
    about,
    ...(text && text.parts > 1 ? [`Part ${part} of ${text.parts}.`] : []),
  ];
  const { caption } = file as Partial<PictureAttrs>;
  const content = [
    `${file.name.replaceAll(/\s+/g, " ")}, ${sizeInWords(found.size)}`,
    ...(caption ? [`Caption: ${caption}`] : []),
    ...(text ? ["", text.part!] : []),
  ];
  const more =
    text && part < text.parts
      ? [`The text goes on: call read again with part: ${part + 1}.`]
      : text?.cut
        ? ["The file goes on, but Loom takes no more of its text than this."]
        : [];
  return {
    text: [head.join(" "), asContent(content.join("\n")), ...more].join("\n"),
    ...(image ? { images: [image] } : {}),
    ...(page ? { pages: [{ id: page.id, title: pageTitle(page) }] } : {}),
  };
}

/** By its address, or by the path of the agent's copy. */
const inMessage = (message: MessageFiles, source: string): FileAttrs | undefined =>
  message.attachment(attachmentIdFrom(source) ?? "") ?? message.attachmentAt(source);

/** A Page with its text, and the files it holds as a row. */
interface InPage {
  page: Page;
  doc: Node;
  held: readonly HeldFile[];
}

function inPage({ page, doc, held }: InPage, address: string): FileAttrs | null {
  const id = attachmentIdFrom(address);
  const cover = page.style?.cover?.of;
  if (cover?.type === "picture" && cover.id === id) return { id, name: cover.name, size: 0 };
  let found: FileAttrs | null = null;
  doc.descendants((node) => {
    const file = attachmentOf(node);
    if (id !== null && file?.id === id) found ??= file;
    return found === null;
  });
  const ofRow = held.find((each) => each.id === id);
  return found ?? (ofRow ? { ...ofRow, size: 0 } : null);
}

async function asPicture(path: string, size: number): Promise<Inside | null> {
  const picture = pictureIn(await headOf(path, pictureHeadBytes));
  // A drawing is text as well, which is more than nothing.
  if (!picture || picture.type === "image/svg+xml") return null;
  const { width, height } = picture;
  const { data: mediaType } = imageMediaType.safeParse(picture.type);
  const why = !mediaType
    ? "Loom can't show you a picture of this kind."
    : size > maxImageBytes || Math.max(width, height) > longestSide
      ? "It is too large for you to look at."
      : null;
  const about = `A picture of ${width}×${height} pixels.`;
  if (why !== null) return { about: `${about} ${why}` };
  const data = (await headOf(path, maxImageBytes)).toString("base64");
  return { about, image: { mediaType: mediaType as ImageMediaType, data } };
}

/** Why a PDF gives no text. */
const withoutText: Record<Exclude<AttachmentText["outcome"], "text" | "other">, string> = {
  "no-text":
    "A PDF without any text: its pages are pictures, as of a scan. You can't read it; tell the person so when it matters.",
  locked: "A PDF that asks for a password, so its text can't be read.",
  broken: "A PDF that is damaged, so its text can't be read.",
  "too-much": "A PDF that is too large or too intricate for Loom to take its text out.",
};

async function asPdf(
  texts: SessionTools["texts"],
  id: string,
  part: number,
): Promise<Inside | null> {
  const known = await texts.of(id, waitMs);
  if (!known) throw new ToolRefusal("Loom is still looking at this file. Try again in a moment.");
  const { outcome, parts, cut } = known;
  if (outcome === "other") return null;
  if (outcome !== "text") return { about: withoutText[outcome] };
  return { about: "The text of a PDF.", text: { part: texts.part(id, part), parts, cut } };
}

async function asTextFile(path: string, size: number, part: number): Promise<Inside | null> {
  const text = textIn(await headOf(path, textFileBytes));
  if (text === null) return null;
  const parts = inParts(text.replaceAll(/\r\n?/g, "\n"));
  return {
    about: "A text file.",
    text: { part: parts[part - 1], parts: parts.length, cut: size > textFileBytes },
  };
}
