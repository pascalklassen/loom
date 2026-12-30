// Pictures and other files in a Page's text. Such a block holds what is to be shown
// before the Attachment itself is there: its name, its size and how large a picture
// is. The Attachment is known by its id, the hash of its content (`attachmentId` in
// @loom/contract), which is why it can stand in the text while it is still sent.
//
// As HTML, and in the Markdown an agent reads and writes, a block names Loom's own
// address, never one of another website. Its Markdown has all that it holds, so that
// an agent can move or copy one by its line, as it is.

import { attachmentId, attachmentUrl } from "@loom/contract";
import { numberFormat } from "@loom/language";
import { Node, type MarkdownToken } from "@tiptap/core";
import type { Node as PageNode } from "@tiptap/pm/model";

/** How wide a picture stands: a third of the text, two thirds, or all of it. */
export const pictureWidths = ["small", "medium", "full"] as const;
export type PictureWidth = (typeof pictureWidths)[number];

export interface FileAttrs {
  id: string;
  /** With the ending that says what it is. */
  name: string;
  /** In bytes. */
  size: number;
}

export interface PictureAttrs extends FileAttrs {
  /** Its own size in pixels. */
  width: number;
  height: number;
  shown: PictureWidth;
  /** What it shows, which screen readers and Claude get as well; "" without one. */
  caption: string;
}

/** An element of HTML, as far as it is read here. */
interface Written {
  getAttribute(name: string): string | null;
}

const isId = (id: unknown): boolean => attachmentId.safeParse(id).success;
const isLength = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0;

function check(fits: (value: never) => boolean, what: string) {
  return (value: unknown) => {
    if (!fits(value as never)) throw new RangeError(`That is no ${what} of an Attachment`);
  };
}

/** Without a default, so no block of theirs is ever made to fill an empty place. */
const id = {
  isRequired: true,
  validate: check(isId, "id"),
  parseHTML: (element: Written) => element.getAttribute("data-attachment"),
  rendered: false,
};
const name = {
  isRequired: true,
  validate: check((each: unknown) => typeof each === "string" && each !== "", "name"),
  parseHTML: (element: Written) => element.getAttribute("data-name") || "File",
  rendered: false,
};
const lengthIn = (attribute: string, least: number) => ({
  isRequired: true,
  validate: check((each: unknown) => isLength(each) && each >= least, attribute),
  parseHTML: (element: Written) =>
    Math.max(least, Number.parseInt(element.getAttribute(`data-${attribute}`) ?? "", 10) || 0),
  rendered: false,
});

/** Only what a Page wrote is read back: an id nobody has would stay missing for good. */
const own = (tag: string) => [
  {
    tag: `${tag}[data-attachment]`,
    // Before the rule for a link.
    priority: 60,
    getAttrs: (element: Written) =>
      isId(element.getAttribute("data-attachment")) ? null : (false as const),
  },
];

const ownAttributes = ({ id: of, name: called, size }: FileAttrs) => ({
  "data-attachment": of,
  "data-name": called,
  "data-size": String(size),
});

/** Letters that would end the words of a link in Markdown. */
const escaped = (words: string): string => words.replace(/[\\[\]]/g, "\\$&").replaceAll("\n", " ");
const unescaped = (words: string): string => words.replace(/\\([\\[\]])/g, "$1");

/** A block's line in Markdown: `what` is in the place of a link's title. */
const lineOf = (words: string, { id: of, name: called }: FileAttrs, what: string): string => {
  const address = attachmentUrl(of, called).replaceAll("(", "%28").replaceAll(")", "%29");
  return `[${escaped(words)}](${address} "${what}")`;
};

/** Reads such a line back, by itself and whole; anything less stays words, as `lineOf` wrote none of it. */
function lineReader(kind: string, sign: string, what: string) {
  const line = String.raw`${sign}\[((?:\\.|[^\\\]\n])*)\]\(/attachments/([0-9a-f]{64})/([^\s"]+) "${what}"\)[ \t]*(?:\n+|$)`;
  const [atStart, below] = [new RegExp(`^ {0,3}${line}`), new RegExp(`\\n {0,3}${line}`)];
  return {
    name: kind,
    level: "block" as const,
    // Right under a line of words it is a block of its own too.
    start: (text: string) => {
      const at = text.search(below);
      return at === -1 ? -1 : at + 1;
    },
    tokenize: (text: string): MarkdownToken | undefined => {
      const [raw, words = "", of, address = "", ...rest] = atStart.exec(text) ?? [];
      const called = nameIn(address);
      if (raw === undefined || !called) return undefined;
      return { type: kind, raw, words: unescaped(words), file: { id: of, name: called }, rest };
    },
  };
}
interface ReadLine extends MarkdownToken {
  words: string;
  file: Pick<FileAttrs, "id" | "name">;
  /** What `what` took out of its place, in its order. */
  rest: string[];
}

function nameIn(address: string): string | null {
  try {
    return decodeURIComponent(address);
  } catch {
    return null;
  }
}

const Picture = Node.create({
  name: "picture",
  group: "block",
  atom: true,
  addAttributes: () => ({
    id,
    name,
    size: lengthIn("size", 0),
    width: lengthIn("width", 1),
    height: lengthIn("height", 1),
    shown: {
      default: "full",
      validate: check((each: PictureWidth) => pictureWidths.includes(each), "width"),
      parseHTML: (element) => {
        const shown = element.getAttribute("data-shown") as PictureWidth;
        return pictureWidths.includes(shown) ? shown : "full";
      },
      rendered: false,
    },
    caption: {
      default: "",
      validate: "string",
      parseHTML: (element) => element.getAttribute("alt") ?? "",
      rendered: false,
    },
  }),
  parseHTML: () => own("img"),
  renderHTML: ({ node }) => {
    const { width, height, shown, caption, ...file } = node.attrs as PictureAttrs;
    return [
      "img",
      {
        src: attachmentUrl(file.id, file.name),
        alt: caption,
        ...ownAttributes(file),
        "data-width": String(width),
        "data-height": String(height),
        "data-shown": shown,
      },
    ];
  },
  renderMarkdown: (node) => {
    const picture = node.attrs as PictureAttrs;
    const { name: called, size, width, height, shown, caption } = picture;
    const what = `${width}×${height}, ${shown}, ${size} bytes`;
    return `!${lineOf(caption || called, picture, what)}`;
  },
  markdownTokenizer: lineReader(
    "picture",
    "!",
    String.raw`([1-9]\d{0,8})×([1-9]\d{0,8}), (${pictureWidths.join("|")}), (\d{1,15}) bytes`,
  ),
  parseMarkdown: (token, helpers) => {
    const { words, file, rest } = token as ReadLine;
    const [width, height, shown, size] = rest;
    return helpers.createNode("picture", {
      ...file,
      size: Number(size),
      width: Number(width),
      height: Number(height),
      shown,
      // Without a caption its name stands there.
      caption: words === file.name ? "" : words,
    });
  },
});

const File = Node.create({
  name: "file",
  group: "block",
  atom: true,
  addAttributes: () => ({ id, name, size: lengthIn("size", 0) }),
  parseHTML: () => own("a"),
  renderHTML: ({ node }) => {
    const file = node.attrs as FileAttrs;
    return ["a", { href: attachmentUrl(file.id, file.name), ...ownAttributes(file) }, file.name];
  },
  renderMarkdown: (node) => {
    const file = node.attrs as FileAttrs;
    return lineOf(file.name, file, `${file.size} bytes`);
  },
  markdownTokenizer: lineReader("file", "", String.raw`(\d{1,15}) bytes`),
  // Its name is the one in the address: other words could lose the ending it opens by.
  parseMarkdown: (token, helpers) => {
    const { file, rest } = token as ReadLine;
    return helpers.createNode("file", { ...file, size: Number(rest[0]) });
  },
});

export const attachmentBlocks = [Picture, File];

/** The Attachment a block is; null for any other. */
export function attachmentOf(node: PageNode): FileAttrs | null {
  return node.type.name === "picture" || node.type.name === "file"
    ? (node.attrs as FileAttrs)
    : null;
}

/** "340 KB", "1.2 MB", "3.4 GB". */
export function sizeInWords(bytes: number): string {
  const kilo = 1024;
  if (bytes < kilo * kilo) return `${Math.max(bytes === 0 ? 0 : 1, Math.round(bytes / kilo))} KB`;
  const mega = bytes / kilo / kilo;
  return mega < kilo ? `${toTenths(mega)} MB` : `${toTenths(mega / kilo)} GB`;
}
const toTenths = numberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** What Search finds a block by: its name, and a picture's caption, each in a line. */
export function wordsOfAttachment(node: PageNode): string {
  const file = attachmentOf(node);
  if (!file) return "";
  return [(file as Partial<PictureAttrs>).caption, file.name].filter(Boolean).join("\n");
}
