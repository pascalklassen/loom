// Claude's Read: what one Page says, a long one in parts.

import { linkAddressOf, pageAddressOf, pageTitle } from "@loom/contract";
import { linksIn } from "@loom/pages";
import { pageMarkdown } from "@loom/pages/markdown";
import type { Node } from "@tiptap/pm/model";
import { loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import { PageError } from "../pages/page-error.ts";
import type { Pages } from "../pages/pages.ts";
import { asContent, titleIn } from "./content.ts";
import type { SessionTools } from "./session-tools.ts";

/**
 * The most characters of a Page in one answer. Claude Code puts an answer of more
 * than 25,000 tokens into a file of its own, outside Loom, and a character is at
 * most about one token.
 */
const partLength = 20_000;

export function readTool({
  sight,
  pages,
  places,
  known,
}: Pick<SessionTools, "sight" | "pages" | "places" | "known">): AgentTool {
  return loomTool("read", {
    description:
      "Reads one Page: its title, where it is, and its text as Markdown. A long Page comes in parts; the answer says how many there are.",
    readOnly: true,
    run: ({ page: address, part = 1 }) => {
      const page = sight.page(address);
      const doc = textOf(pages, page.id);
      const parts = inParts(pageMarkdown(doc, sight.linkWords()));
      const text = parts[part - 1];
      if (text === undefined) {
        throw new ToolRefusal(
          parts.length === 1
            ? "This Page has only one part."
            : `This Page has only ${parts.length} parts.`,
        );
      }
      known.set(page.id, { title: page.title, text: doc });
      const seen = sight.pages();
      const inside = seen.filter(({ parentId }) => parentId === page.id).length;
      const head = [
        `${pageAddressOf(page.id)}, last changed ${new Date(page.updatedAt).toISOString()}.`,
        ...(page.icon === null ? [] : [`Its icon is ${page.icon}.`]),
        ...(parts.length > 1 ? [`Part ${part} of ${parts.length}.`] : []),
        ...(inside > 0
          ? [`${inside === 1 ? "1 Page is" : `${inside} Pages are`} inside it: find lists them.`]
          : []),
      ];
      const title = `# ${titleIn(page)}\nIn ${places().of(page, seen)}`;
      const workspaces = sight.workspacesBehind(
        linksIn(doc).filter((to) => text.includes(`](${linkAddressOf(to)})`)),
      );
      const behind =
        workspaces.length > 0
          ? `\nThe Workspaces of this Project it links to, and how they are now:\n${asContent(workspaces.join("\n"))}`
          : "";
      const more =
        part < parts.length ? `\nThe text goes on: call read again with part: ${part + 1}.` : "";
      return {
        text: `${head.join(" ")}\n${asContent(`${title}\n\n${text || "(It has no text yet.)"}`)}${behind}${more}`,
        pages: [{ id: page.id, title: pageTitle(page) }],
      };
    },
  });
}

function textOf(pages: Pages, id: string): Node {
  try {
    return pages.read(id);
  } catch (error) {
    if (error instanceof PageError) throw new ToolRefusal(error.message);
    throw error;
  }
}

/** Cuts a long text where a block ends, or a line, or a word, whichever the part still has. */
function inParts(text: string): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > partLength) {
    const cut =
      ["\n\n", "\n", " "]
        .map((end) => rest.lastIndexOf(end, partLength))
        // Not so early that a part is hardly one.
        .find((at) => at > partLength / 2) ?? wholeCharacters(rest, partLength);
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^(?:\n+| )/, "");
  }
  return [...parts, rest];
}

/** The same place in a text, or the one before it where that would halve an emoji. */
const wholeCharacters = (text: string, at: number): number =>
  /[\uD800-\uDBFF]/.test(text[at - 1]!) ? at - 1 : at;
