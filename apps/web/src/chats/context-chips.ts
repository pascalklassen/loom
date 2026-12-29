// Context chips: what the person adds to a message besides its words, by
// dropping a tab, a tree file, an editor selection or a file from their
// computer on the composer, or by a menu. Each is sent as an `@path` mention
// Claude Code reads, or as an image. A chat that opens no files gets what is in
// a file instead.

import type {
  DiffSide,
  ImageMediaType,
  PanelParams,
  PromptFile,
  PromptImage,
} from "@loom/contract";
import { imageMediaTypeOf } from "@loom/contract";

export type ContextChip =
  /** A file of the checkout. */
  | { kind: "file"; path: string }
  /** Lines of a file of the checkout: an editor selection. */
  | { kind: "lines"; path: string; start: number; end: number }
  /** A file's staged or unstaged change: a diff tab. */
  | { kind: "diff"; path: string; side: DiffSide }
  /** An image of the checkout, which the server reads and sends as an image. */
  | { kind: "image"; path: string }
  /** An image from the person's computer, with its bytes in base64. */
  | { kind: "picture"; name: string; mediaType: ImageMediaType; data: string }
  /** Another file from the person's computer, by a path the server can read. */
  | { kind: "attached"; name: string; path: string; file?: File }
  /** One whose content goes with the message. */
  | { kind: "content"; file: PromptFile };

/** The message a composer sends: the chips' mentions first, then the words; the images; the files. */
export function contextMessage(
  chips: readonly ContextChip[],
  words: string,
): { text: string; images: PromptImage[]; files: PromptFile[] } {
  const mentions = chips.flatMap((chip): string[] => {
    switch (chip.kind) {
      case "file":
        return [mention(chip.path)];
      case "lines":
        return [
          `${mention(chip.path)}#L${chip.start}${chip.end === chip.start ? "" : `-${chip.end}`}`,
        ];
      case "diff":
        return [`${mention(chip.path)} (the ${chip.side} changes)`];
      case "attached":
        return [mention(chip.path)];
      case "image":
      case "picture":
      case "content":
        return [];
    }
  });
  const images = chips.flatMap((chip): PromptImage[] => {
    if (chip.kind === "image") return [{ name: nameOf(chip.path), path: chip.path }];
    if (chip.kind === "picture") {
      return [{ name: chip.name, mediaType: chip.mediaType, data: chip.data }];
    }
    return [];
  });
  const text = [mentions.join("\n"), words.trim()].filter(Boolean).join("\n\n");
  const files = chips.flatMap((chip) => (chip.kind === "content" ? [chip.file] : []));
  return { text, images, files };
}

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
    case "picture":
    case "attached":
      return chip.name;
    case "content":
      return chip.file.name;
  }
}

/** Where a chip's file is, as its tooltip says. */
export function chipPlace(chip: ContextChip): string {
  return "path" in chip ? chip.path : chipLabel(chip);
}

/** Whether a chip brings what it is about along, for an agent that opens no files. */
export function bringsContent(chip: ContextChip): boolean {
  return chip.kind === "picture" || chip.kind === "content";
}

/** Two chips that mean the same thing have the same key: adding one again changes nothing. */
export function chipKey(chip: ContextChip): string {
  switch (chip.kind) {
    case "lines":
      return `lines:${chip.path}:${chip.start}-${chip.end}`;
    case "diff":
      return `diff:${chip.path}:${chip.side}`;
    case "picture":
      return `picture:${chip.name}:${chip.data.length}:${chip.data.slice(0, 64)}`;
    case "content": {
      const inside = chip.file.kind === "pdf" ? chip.file.data : chip.file.text;
      return `content:${chip.file.name}:${inside.length}:${inside.slice(0, 64)}`;
    }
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

/** An `@` mention as Claude Code reads it; a path with a space is quoted. */
function mention(path: string): string {
  return /\s/.test(path) ? `@"${path}"` : `@${path}`;
}

function nameOf(path: string): string {
  return path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
}
