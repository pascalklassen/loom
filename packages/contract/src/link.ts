// What a link in a Page's body leads to: another Page, a Workspace, a chat, or a file
// or some lines of one. And the address of each, by which an agent writes one and the
// person copies one. How a text holds them is `@loom/pages`' (links.ts).

import { z } from "zod";
import { pageAddressOf } from "./loom-tools.ts";
import { projectId } from "./project.ts";

/**
 * A file by its path in its Project's repository, with `/` between folders. It never
 * leads out of there by itself; whether a link on the disk does, whoever reads the
 * file looks (`insideCheckout`).
 */
export const linkedFile = z
  .string()
  .min(1)
  .max(4096)
  .refine(
    (path) =>
      !/\p{Cc}/u.test(path) &&
      path.isWellFormed() &&
      path.split(/[/\\]/).every((part) => part !== "" && part !== "." && part !== ".."),
    { error: "No file has such a path" },
  );

/** Lines of a file, the first and the last one, counted from 1. */
export const linkedLines = z
  .strictObject({ from: z.int().positive(), to: z.int().positive() })
  .refine(({ from, to }) => from <= to, { error: "Lines go from the first to the last" });
export type LinkedLines = z.infer<typeof linkedLines>;

/** As many letters of what lines say are kept with a link: enough to find them by. */
export const mostWordsOfLines = 10_000;
/** And so many lines above and below them, where others say the same. */
export const mostLinesAround = 50;

const wordsSaid = z.string().max(mostWordsOfLines);
const linesAround = z.array(wordsSaid).max(mostLinesAround);
/**
 * What lines said when they were linked. Where others in the file said the same, with the
 * lines right above and below, without how far in they stand, that told them apart: none
 * at all, if nothing near them did.
 */
export const linesSaid = z.union([
  wordsSaid,
  z.strictObject({ words: wordsSaid, above: linesAround, below: linesAround }),
]);
export type LinesSaid = z.infer<typeof linesSaid>;

export type LinkedFile = {
  kind: "file";
  projectId: string;
  path: string;
  lines: LinkedLines | null;
};
/** A Page, or a block in its text by the id that has as one of its `parts`. */
export type LinkedPage = { kind: "page"; id: string; part?: string };
export type LinkTarget = LinkedPage | { kind: "workspace" | "chat"; id: string } | LinkedFile;

/** What a link shows once what it led to is gone for good, and its name with it. */
export const deletedName: Record<Exclude<LinkTarget["kind"], "file">, string> = {
  page: "Deleted Page",
  workspace: "Deleted Workspace",
  chat: "Deleted chat",
};

/** What a link to a block shows: "Beds for next year › Order the seeds". One that says nothing has its Page's title. */
export const partName = (title: string, words: string): string =>
  words === "" ? title : `${title} › ${words}`;

export const nameOfFile = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/** "40–52", or "40" for a single one. */
export const linesInWords = ({ from, to }: LinkedLines): string =>
  from === to ? `${from}` : `${from}–${to}`;

/** Where a linked file is, in words: "src/landing.ts:40–52". */
export const linkedFilePath = ({ path, lines }: Pick<LinkedFile, "path" | "lines">): string =>
  path + (lines ? `:${linesInWords(lines)}` : "");

/** What a link to a file shows: "landing.ts:40–52". */
export const linkedFileName = ({ path, lines }: Pick<LinkedFile, "path" | "lines">): string =>
  linkedFilePath({ path: nameOfFile(path), lines });

// ---------------------------------------------------------------- addresses

/** Lines in an address: "L40-L52", or "L40". */
export const linesInAddress = ({ from, to }: LinkedLines): string =>
  from === to ? `L${from}` : `L${from}-L${to}`;

export function linesFrom(text: string): LinkedLines | null {
  const [, from, to = from] = /^L(\d{1,9})(?:-L?(\d{1,9}))?$/i.exec(text) ?? [];
  const lines = linkedLines.safeParse({ from: Number(from), to: Number(to) });
  return lines.success ? lines.data : null;
}

const encoded = (part: string): string =>
  encodeURIComponent(part).replaceAll(/[()!'*]/g, (sign) => `%${sign.charCodeAt(0).toString(16)}`);

/** Where a link leads, as an agent reads and writes it. */
export function linkAddressOf(to: LinkTarget): string {
  switch (to.kind) {
    case "page":
      return pageAddressOf(to.id) + (to.part === undefined ? "" : `#${to.part}`);
    case "workspace":
      return `/workspaces/${to.id}`;
    case "chat":
      return `/chats/${to.id}`;
    case "file": {
      const path = to.path.split("/").map(encoded).join("/");
      return `/projects/${to.projectId}/files/${path}${to.lines ? `#${linesInAddress(to.lines)}` : ""}`;
    }
  }
}

/** The tabs of Code that show a file itself, as its address names them. */
const fileTab = /^(?:file|markdown|image):(.+)$/su;

const id = z.uuid().transform((given) => given.toLowerCase());

/**
 * What an address of Loom's own leads to, or null: one that `linkAddressOf` gives, or
 * that of the thing's page in the web app. Only a path is one (`/pages/…`), not the
 * address of a website. Whether Loom has what it names is for the caller to say.
 */
export function linkTargetAt(address: string): LinkTarget | null {
  if (!/^\/(?![/\\])/.test(address)) return null;
  const url = URL.parse(address, "http://loom.invalid");
  if (url?.host !== "loom.invalid") return null;
  const { pathname, searchParams, hash } = url;
  const [, kind, named] =
    /^\/(?:projects\/[^/]+\/)?(?:workspaces\/[^/]+\/(?=chats\/))?(pages|workspaces|chats)\/([^/]+)\/?$/.exec(
      pathname,
    ) ?? [];
  if (kind) {
    const known = id.safeParse(named);
    if (!known.success || (kind === "pages" && !pathname.startsWith("/pages/"))) return null;
    if (kind !== "pages") return { kind: kind === "chats" ? "chat" : "workspace", id: known.data };
    const part = id.safeParse(hash.slice(1));
    return { kind: "page", id: known.data, ...(part.success ? { part: part.data } : {}) };
  }
  const [, inFiles, path] = /^\/projects\/([^/]+)\/files\/(.+)$/.exec(pathname) ?? [];
  if (inFiles) return fileAt(inFiles, decoded(path!), hash.slice(1));
  const [, inCode] = /^\/projects\/([^/]+)\/(?:workspaces\/[^/]+\/)?code\/?$/.exec(pathname) ?? [];
  const [, open] = fileTab.exec(searchParams.get("tab") ?? "") ?? [];
  return inCode && open ? fileAt(inCode, open, searchParams.get("lines") ?? "") : null;
}

function fileAt(project: string, path: string | null, lines: string): LinkedFile | null {
  const inProject = projectId.safeParse(project);
  const file = linkedFile.safeParse(path);
  if (!inProject.success || !file.success) return null;
  return { kind: "file", projectId: inProject.data, path: file.data, lines: linesFrom(lines) };
}

function decoded(path: string): string | null {
  try {
    return decodeURIComponent(path);
  } catch {
    return null;
  }
}
