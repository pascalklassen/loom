// Context chips: what the person adds to a message besides its words, by
// dropping a tab, a tree file, an editor selection or a file from their
// computer on the composer, or by a menu. What lies in the checkout is sent as an
// `@path` mention Claude Code reads, or as an image; a file of the person's is an
// Attachment, which the message names.

import type {
  DiffSide,
  MessageAttachment,
  PanelParams,
  PromptImage,
  SentAttachment,
} from "@loom/contract";
import { fileMention as mention, imageMediaTypeOf } from "@loom/contract";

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
  | { kind: "outside"; name: string; path: string };

/** The message a composer sends: the chips' mentions first, then the words; the images; the Attachments. */
export function contextMessage(
  chips: readonly ContextChip[],
  words: string,
): { text: string; images: PromptImage[]; attachments: MessageAttachment[] } {
  const mentions = chips.flatMap((chip): string[] => {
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
        return [];
    }
  });
  return {
    text: [mentions.join("\n"), words.trim()].filter(Boolean).join("\n\n"),
    images: chips.flatMap((chip) =>
      chip.kind === "image" ? [{ name: nameOf(chip.path), path: chip.path }] : [],
    ),
    attachments: attachmentsOf(chips).map(({ id, name }) => ({ id, name })),
  };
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
      return `${nameOf(chip.path)} · ${chip.side} changes`;
    case "attachment":
    case "outside":
      return chip.name;
  }
}

/** Where a chip's file is, as its tooltip says. */
export function chipPlace(chip: ContextChip): string {
  return "path" in chip ? chip.path : chipLabel(chip);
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
