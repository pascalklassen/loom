// Context chips: what the person adds to a message besides its words, by
// dropping a tab, a tree file, an editor selection or a file from their
// computer on the composer, or by a menu. Each is sent as an `@path` mention
// Claude Code reads, or as an image. A chat that opens no files gets what is in
// a file instead. A Page goes as a Mention and words of one beside the message, as
// "Ask Claude" on a Page puts them there.

import type {
  DiffSide,
  FromPages,
  ImageMediaType,
  Mention,
  MentionPlace,
  PanelParams,
  PromptFile,
  PromptImage,
} from "@loom/contract";
import { imageMediaTypeOf } from "@loom/contract";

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
  /** An image from the person's computer, with its bytes in base64. */
  | { kind: "picture"; name: string; mediaType: ImageMediaType; data: string }
  /** Another file from the person's computer, by a path the server can read. */
  | { kind: "attached"; name: string; path: string; file?: File }
  /** One whose content goes with the message. */
  | { kind: "content"; file: PromptFile }
  /** A Page, by the name it had: the message mentions it. */
  | { kind: "page"; id: string; title: string }
  /** Words selected in a Page, or its blocks. */
  | { kind: "words"; pageId: string; words: string };

/**
 * The message a composer sends: the chips' `@path` mentions first, then the words with
 * the Pages mentioned in them; the images; the files; and what goes from Pages.
 */
export function contextMessage(
  chips: readonly ContextChip[],
  words: string,
  placed: readonly PlacedMention[] = [],
): { text: string; images: PromptImage[]; files: PromptFile[] } & FromPages {
  const paths = chips.flatMap((chip): string[] => {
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
      case "page":
      case "words":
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
  const files = chips.flatMap((chip) => (chip.kind === "content" ? [chip.file] : []));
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
    images,
    files,
    ...(mentions.length > 0 ? { mentions } : {}),
    ...(passages.length > 0 ? { passages } : {}),
  };
}

/** The first of these words, short enough for a chip, in quotes. */
export function quoted(words: string): string {
  const line = words.trim().replaceAll(/\s+/g, " ");
  return `“${line.length > 48 ? `${line.slice(0, 46).trimEnd()}…` : line}”`;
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

/** Whether a chip needs no file opened: it brings what it is about along, or it is of a Page. */
export function needsNoFiles(chip: ContextChip): boolean {
  switch (chip.kind) {
    case "picture":
    case "content":
    case "page":
    case "words":
      return true;
    default:
      return false;
  }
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

/** An `@` mention as Claude Code reads it; a path with a space is quoted. */
function mention(path: string): string {
  return /\s/.test(path) ? `@"${path}"` : `@${path}`;
}

function nameOf(path: string): string {
  return path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
}
