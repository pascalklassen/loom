// Claude's Read: what one Page says, a long one in parts.

import { pageAddressOf, pageTitle } from "@loom/contract";
import { pageMarkdown } from "@loom/pages/markdown";
import type { Node } from "@tiptap/pm/model";
import { loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import { PageError } from "../pages/page-error.ts";
import type { Pages } from "../pages/pages.ts";
import { inParts } from "../text-parts.ts";
import { asContent, titleIn, titleLine } from "./content.ts";
import { readAttachment } from "./read-attachment.ts";
import type { SessionTools } from "./session-tools.ts";

export function readTool(
  tools: Pick<SessionTools, "sight" | "pages" | "places" | "known" | "attachments" | "texts">,
): AgentTool {
  const { sight, pages, places, known } = tools;
  return loomTool("read", {
    description:
      "Reads one Page: its title, where it is, and its text as Markdown. A long Page comes in parts; the answer says how many there are. Its pictures and files are lines with an address, /attachments/…: with that as `attachment` you see the picture, or get the text of the PDF or text file.",
    readOnly: true,
    run: ({ page: address, attachment, part = 1 }) => {
      const page = sight.page(address);
      const doc = textOf(pages, page.id);
      if (attachment !== undefined) return readAttachment(tools, { page, doc, attachment, part });
      const linked = sight.linked();
      const parts = inParts(
        pageMarkdown(doc, (id) => {
          const to = linked.get(id);
          return to ? titleLine(to) : "Deleted Page";
        }),
      );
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
      const more =
        part < parts.length ? `\nThe text goes on: call read again with part: ${part + 1}.` : "";
      return {
        text: `${head.join(" ")}\n${asContent(`${title}\n\n${text || "(It has no text yet.)"}`)}${more}`,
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
