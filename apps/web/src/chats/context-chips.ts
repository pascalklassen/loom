// Context chips: what the person adds to a message besides its words, by
// dropping a tab, a tree file, an editor selection or a file from their
// computer on the composer, or by a menu. What lies in the checkout is sent as an
// `@path` mention Claude Code reads, or as an image; a file of the person's is an
// Attachment, which the message names. A Page goes as a Mention and words of one beside
// the message, as "Ask Claude" on a Page puts them there.

import type {
  DiffSide,
  FromPages,
  Mention,
  MentionPlace,
  MessageAttachment,
  PanelParams,
  PromptImage,
  SentAttachment,
} from "@loom/contract";
import { fileMention as mention, imageMediaTypeOf } from "@loom/contract";
import { t } from "@loom/language";

/** A Page the person picked with "@", and where in the words its name stands. */
export type PlacedMention = Mention & { at: MentionPlace };

export type ContextChip =
  /** A file of the checkout. */
  | { kind: "file"; path: string }
  /** Lines of a file of the checkout: an editor selection. */
  | { kind: "lines"; path: string; start: number; end: number }
  /** A file's staged or unstaged change: a diff tab. */
  | { kind: "diff"; path: string; side: DiffSide }
  /** An image of the checkout, which the server reads and sends as an image. */
  | { kind: "image"; path: string }
  /** A picture or a file of the person's, on its way to Loom or there (attachments/sending.ts). */
  | ({ kind: "attachment" } & SentAttachment)
  /** What can be no Attachment, by where it lies on this computer: a folder, or a huge file. */
  | { kind: "outside"; name: string; path: string }
  /** A Page, by the name it had: the message mentions it. */
  | { kind: "page"; id: string; title: string }
  /** Words selected in a Page, or its blocks. */
  | { kind: "words"; pageId: string; words: string };

/**
 * The message a composer sends: the chips' `@path` mentions first, then the words with
 * the Pages mentioned in them; the images; the Attachments; and what goes from Pages.
 */
export function contextMessage(
  chips: readonly ContextChip[],
  words: string,
  placed: readonly PlacedMention[] = [],
): { text: string; images: PromptImage[]; attachments: MessageAttachment[] } & FromPages {
  const paths = chips.flatMap((chip): string[] => {
    switch (chip.kind) {
      case "file":
      case "outside":
        return [mention(chip.path)];
      case "lines":
        return [
          `${mention(chip.path)}#L${chip.start}${chip.end === chip.start ? "" : `-${chip.end}`}`,
        ];
      case "diff":
        return [`${mention(chip.path)} (the ${chip.side} changes)`];
      case "image":
      case "attachment":
      case "page":
      case "words":
        return [];
    }
  });
  const text = [paths.join("\n"), words.trim()].filter(Boolean).join("\n\n");
  // How much further on the words stand than where they were typed.
  const moved = text.length - words.trim().length - (words.length - words.trimStart().length);
  const mentions: Mention[] = [
    ...placed.map(({ pageId, at: { from, to } }) => ({
      pageId,
      at: { from: from + moved, to: to + moved },
    })),
    ...chips.flatMap((chip) => (chip.kind === "page" ? [{ pageId: chip.id }] : [])),
  ];
  const passages = chips.flatMap((chip) =>
    chip.kind === "words" ? [{ pageId: chip.pageId, words: chip.words }] : [],
  );
  return {
    text,
    images: chips.flatMap((chip) =>
      chip.kind === "image" ? [{ name: nameOf(chip.path), path: chip.path }] : [],
    ),
    attachments: attachmentsOf(chips).map(({ id, name }) => ({ id, name })),
    ...(mentions.length > 0 ? { mentions } : {}),
    ...(passages.length > 0 ? { passages } : {}),
  };
}

/** The first of these words, short enough for a chip, in quotes. */
export function quoted(words: string): string {
  const line = words.trim().replaceAll(/\s+/g, " ");
  return t("common.quoted", {
    title: line.length > 48 ? `${line.slice(0, 46).trimEnd()}…` : line,
  });
}

/** The Attachments among them. */
export const attachmentsOf = (chips: readonly ContextChip[]) =>
  chips.filter((chip) => chip.kind === "attachment");

/** How a chip reads on the composer. */
export function chipLabel(chip: ContextChip): string {
  switch (chip.kind) {
    case "file":
    case "image":
      return nameOf(chip.path);
    case "lines":
      return `${nameOf(chip.path)}:${chip.start}${chip.end === chip.start ? "" : `–${chip.end}`}`;
    case "diff":
      return t(`chats.context.${chip.side}`, { name: nameOf(chip.path) });
    case "attachment":
    case "outside":
      return chip.name;
    case "page":
      return chip.title;
    case "words":
      return quoted(chip.words);
  }
}

/** Where a chip's file is, or what it holds, as its tooltip says. */
export function chipPlace(chip: ContextChip): string {
  return "path" in chip ? chip.path : chip.kind === "words" ? chip.words : chipLabel(chip);
}

/** Whether Claude has to open a file on this computer for it. */
export function isOnDisk({ kind }: ContextChip): boolean {
  return kind !== "attachment" && kind !== "page" && kind !== "words";
}

/** Two chips that mean the same thing have the same key: adding one again changes nothing. */
export function chipKey(chip: ContextChip): string {
  switch (chip.kind) {
    case "lines":
      return `lines:${chip.path}:${chip.start}-${chip.end}`;
    case "diff":
      return `diff:${chip.path}:${chip.side}`;
    case "attachment":
      return `attachment:${chip.id}`;
    case "page":
      return `page:${chip.id}`;
    case "words":
      return `words:${chip.pageId}:${chip.words}`;
    default:
      return `${chip.kind}:${chip.path}`;
  }
}

/** A file of the checkout: an image goes as an image, anything else as a mention. */
export function chipOfPath(path: string): ContextChip {
  return imageMediaTypeOf(path) ? { kind: "image", path } : { kind: "file", path };
}

/**
 * A tab as context: a file (or image, or markdown) tab by its path, a diff tab
 * by its path and the side it shows. Other tabs (Settings, Doctor, Compare)
 * add nothing.
 */
export function chipOfTab(
  params: PanelParams,
  sideOf: (path: string) => DiffSide,
): ContextChip | null {
  if (!params.path) return null;
  switch (params.kind) {
    case "file":
    case "markdown":
    case "image":
      return chipOfPath(params.path);
    case "diff":
      return { kind: "diff", path: params.path, side: sideOf(params.path) };
    default:
      return null;
  }
}

function nameOf(path: string): string {
  return path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
}
