// The links in a line of a Page's text: to another Page (page-link.ts), to a
// Workspace, to a chat, and to a file or some lines of one. Each is one node with what
// it leads to and no words: whoever draws or reads the text says what that is called
// now (`NameOf`). A new kind of link is one more case in `linkedBy` and `linkNode`.

import {
  linesFrom,
  linesInAddress,
  linkedFile,
  linesSaid,
  linkedLines,
  projectId,
  sessionId,
  workspaceId,
  type LinesSaid,
  type LinkedFile,
  type LinkTarget,
} from "@loom/contract";
import { Node as Block } from "@tiptap/core";
import type { Mark, Node, Schema } from "@tiptap/pm/model";
import { wordsOfLines } from "./lines-said.ts";
import { PageLink } from "./page-link.ts";

/**
 * What a link shows. `words` is what the lines it leads to said, where the link keeps
 * that: two links to the same lines may show different ones today.
 */
export type NameOf = (to: LinkTarget, words?: LinesSaid | null) => string;

interface Checked {
  safeParse: (value: unknown) => { success: boolean };
}
const holds = (kind: Checked, value: unknown): boolean => kind.safeParse(value).success;
const refusing = (kind: Checked, why: string) => (value: unknown) => {
  if (!holds(kind, value)) throw new RangeError(why);
};

/** All links are alike in the text: one sign, which the caret goes past as past a letter. */
const link = {
  group: "inline",
  inline: true,
  atom: true,
  selectable: false,
  renderText: () => "\ufffc",
};

const linkToThing = (name: string, kind: "workspace" | "chat", id: Checked) =>
  Block.create({
    ...link,
    name,
    addAttributes: () => ({
      id: {
        validate: refusing(id, `No ${kind} has such an id`),
        parseHTML: (element) => element.getAttribute(`data-${kind}`),
      },
    }),
    parseHTML: () => [
      {
        tag: `a[data-${kind}]`,
        priority: 60,
        getAttrs: (element) => (holds(id, element.getAttribute(`data-${kind}`)) ? null : false),
      },
    ],
    renderHTML: ({ node }) => ["a", { [`data-${kind}`]: node.attrs["id"] as string }],
  });

export const WorkspaceLink = linkToThing("workspaceLink", "workspace", workspaceId);
export const ChatLink = linkToThing("chatLink", "chat", sessionId);

/**
 * A file as it is today, by its Project and its path, with the lines that are meant if
 * not all of it. `words` is what those lines said as they were linked, where that is
 * known: so they can be found again once they have moved.
 */
export const FileLink = Block.create({
  ...link,
  name: "fileLink",
  addAttributes: () => ({
    projectId: {
      validate: refusing(projectId, "No Project has such an id"),
      parseHTML: (element) => element.getAttribute("data-project"),
    },
    path: {
      validate: refusing(linkedFile, "No file has such a path"),
      parseHTML: (element) => element.getAttribute("data-file"),
    },
    lines: {
      default: null,
      validate: refusing(linkedLines.nullable(), "A file has no such lines"),
      parseHTML: (element) => linesFrom(element.getAttribute("data-lines") ?? ""),
    },
    words: {
      default: null,
      validate: refusing(linesSaid.nullable(), "These are no words of lines"),
      parseHTML: (element) => {
        const given = element.getAttribute("data-words");
        if (given === null) return null;
        const words = wordsOfLines(given);
        const around = element.getAttribute("data-around");
        return around === null ? words : withAround(words, around);
      },
    },
  }),
  parseHTML: () => [
    {
      tag: "a[data-file]",
      priority: 60,
      getAttrs: (element) =>
        holds(linkedFile, element.getAttribute("data-file")) &&
        holds(projectId, element.getAttribute("data-project"))
          ? null
          : false,
    },
  ],
  renderHTML: ({ node }) => [
    "a",
    linkAttributes(linkTargetOf(node)!, node.attrs["words"] as LinesSaid | null),
  ],
});

/** What lines said, with those around them as `linkAttributes` writes these. */
function withAround(words: string, around: string): LinesSaid {
  try {
    const said = linesSaid.safeParse({ words, ...(JSON.parse(around) as object) });
    return said.success ? said.data : words;
  } catch {
    return words;
  }
}

/** What says in HTML where a link leads, as the kinds above read it. */
export function linkAttributes(to: LinkTarget, said?: LinesSaid | null): Record<string, string> {
  if (to.kind === "page" && to.part) return { "data-page": to.id, "data-part": to.part };
  if (to.kind !== "file") return { [`data-${to.kind}`]: to.id };
  const { words, ...around } = typeof said === "object" && said !== null ? said : { words: said };
  return {
    "data-project": to.projectId,
    "data-file": to.path,
    ...(to.lines ? { "data-lines": linesInAddress(to.lines) } : {}),
    ...(to.lines && words ? { "data-words": wordsOfLines(words) } : {}),
    ...(to.lines && words && "above" in around ? { "data-around": JSON.stringify(around) } : {}),
  };
}

export const linkBlocks = [PageLink, WorkspaceLink, ChatLink, FileLink];

/** What a node of this type and with these attributes leads to; null for any that is no link of these. */
export function linkedBy(
  type: string | undefined,
  attrs: Record<string, unknown> | undefined = {},
): LinkTarget | null {
  switch (type) {
    case PageLink.name:
      return {
        kind: "page",
        id: attrs["id"] as string,
        ...(attrs["part"] ? { part: attrs["part"] as string } : {}),
      };
    case WorkspaceLink.name:
      return { kind: "workspace", id: attrs["id"] as string };
    case ChatLink.name:
      return { kind: "chat", id: attrs["id"] as string };
    case FileLink.name: {
      const { projectId: project, path, lines } = attrs;
      return {
        kind: "file",
        projectId: project as string,
        path: path as string,
        lines: (lines as { from: number; to: number } | null | undefined) ?? null,
      };
    }
    default:
      return null;
  }
}

export const linkTargetOf = (node: Node): LinkTarget | null => linkedBy(node.type.name, node.attrs);

/** The link that leads there. */
export function linkNode({ nodes }: Schema, to: LinkTarget, marks: readonly Mark[] = []): Node {
  const { kind, ...attrs } = to;
  return nodes[`${kind}Link`]!.create(attrs, undefined, marks);
}

/** What a text links to, each once. */
export function linksIn(doc: Node): LinkTarget[] {
  const found = new Map<string, LinkTarget>();
  doc.descendants((node) => {
    const to = linkTargetOf(node);
    if (to) found.set(JSON.stringify(to), to);
  });
  return [...found.values()];
}

export type FileLinkIn = {
  to: LinkedFile;
  /** What its lines said as they were linked, where that is known. */
  words: LinesSaid | null;
  /** Where it stands in the text. */
  at: number;
};

/** Every link to a file in a text. */
export function fileLinksIn(doc: Node): FileLinkIn[] {
  const found: FileLinkIn[] = [];
  doc.descendants((node, at) => {
    const to = linkTargetOf(node);
    if (to?.kind === "file") found.push({ to, words: node.attrs["words"] as LinesSaid | null, at });
  });
  return found;
}

/** The Pages a text links to, each once, in an order of their own. */
export function pagesLinkedIn(doc: Node): string[] {
  const ids = linksIn(doc).flatMap((to) => (to.kind === "page" ? [to.id] : []));
  return [...new Set(ids)].toSorted();
}
