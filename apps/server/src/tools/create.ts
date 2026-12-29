// Claude's Create: new Pages, with their text.

import { pageAddressOf, pagesAtOnce, type ToolPageChange } from "@loom/contract";
import { linkedPage, pageFormat, type PageDoc } from "@loom/pages";
import { docOf, readMarkdown } from "@loom/pages/markdown";
import type { Node } from "@tiptap/pm/model";
import { loomTool, type AgentTool } from "../agents/agent-tool.ts";
import { iconIn } from "./icon.ts";
import { aboutFiles, placed } from "./placed.ts";
import {
  answered,
  asTitle,
  inOneGo,
  part,
  refuseUnseenLinks,
  type Done,
  type SessionTools,
} from "./session-tools.ts";

export function createTool(tools: SessionTools): AgentTool {
  const { sight, known, places, wroteOn } = tools;
  return loomTool("create", {
    description: `Makes new Pages, up to ${pagesAtOnce} in one call: all of them or none. They stand on top of what is in their place, in the order you give. The text is Markdown: headings, lists, checklists (“- [ ]”), quotes, code, tables (“<br>” starts a new line in a cell), dividers (“---”), and links, to a website as [words](https://…) and to a Page as [its title](/pages/<id>). A quote whose first line starts with an emoji is a callout: “> 💡 …”. ${aboutFiles} It doesn't ask the person first; they see the Pages at once.`,
    readOnly: false,
    run: async ({ pages: given }) => {
      const texts = await placed(
        tools,
        given.map(({ text = "" }, index) => ({ about: `Page ${index + 1} of these`, text })),
      );
      const asked = given.map((each, index) => ({ ...each, text: texts[index]! }));
      const done = inOneGo(tools, (pages) => {
        const made = asked
          .map((each, index) => ({ ...each, about: `Page ${index + 1} of these` }))
          // Each goes on top, so the first comes last.
          .toReversed()
          .map(({ title, text, icon, in: where, about }) =>
            part(about, () => {
              const doc = docOf(readMarkdown(text.replaceAll(/^\s*\n|\s+$/g, "")));
              refuseUnseenLinks(sight, doc);
              const place = sight.place(where);
              const page = pages.create({
                ...place,
                title: asTitle(title),
                icon: iconIn(icon ?? null),
                doc,
              });
              return { page, doc };
            }),
          )
          .toReversed();
        const seen = sight.pages();
        return made.map(({ page, doc }): Done & { doc: Node } => ({
          page,
          doc,
          change: { type: "created", in: places().of(page, seen), ...startOf(doc) },
        }));
      });
      for (const { page, doc } of done) known.set(page.id, { title: page.title, text: doc });
      wroteOn(done.map(({ page }) => page.id));
      return answered("Made. You know what they say, so you can change them right away.", done);
    },
  });
}

type Created = Extract<ToolPageChange, { type: "created" }>;

/** How much of a new Page the chat keeps to show, in letters; the Page has all of it. */
const shownAtMost = 4000;

/** What a Page says, as far as the chat shows it. */
function startOf(doc: Node): Pick<Created, "text" | "format" | "cut"> {
  let size = 0;
  const shown = doc.children.filter((block) => (size += block.nodeSize) <= shownAtMost);
  // Of a first block that is too long by itself, the start of its words.
  const start = doc.textBetween(0, Math.min(shownAtMost, doc.content.size), "\n", (node) => {
    const id = linkedPage(node);
    return id === null ? "" : `[Page](${pageAddressOf(id)})`;
  });
  const text = shown.length > 0 ? shown : readMarkdown(start);
  return {
    text: text.map((block) => block.toJSON() as PageDoc),
    format: pageFormat,
    cut: shown.length < doc.childCount,
  };
}
