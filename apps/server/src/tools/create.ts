// Claude's Create: new Pages, with their text.

import { linkAddressOf, pagesAtOnce, type ToolPageChange } from "@loom/contract";
import { linkTargetOf, pageFormat, type PageDoc } from "@loom/pages";
import { docOf, readMarkdown } from "@loom/pages/markdown";
import type { Node } from "@tiptap/pm/model";
import { loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import { iconIn } from "./icon.ts";
import { aboutFiles, placed } from "./placed.ts";
import type { KnownPage } from "./known-pages.ts";
import { rememberLines } from "./lines-said.ts";
import { knownValues, setupAround, setupGiven, valuesForChat, valuesGiven } from "./row-values.ts";
import {
  answered,
  asTitle,
  inOneGo,
  part,
  refuseUnseenLinks,
  titlesFor,
  type Done,
  type SessionTools,
} from "./session-tools.ts";
import { aboutViews, refuseUnseenViews, viewWords } from "./views-in-text.ts";

export function createTool(tools: SessionTools): AgentTool {
  const { sight, known, places, databases, today, wroteOn } = tools;
  return loomTool("create", {
    description: `Makes new Pages, up to ${pagesAtOnce} in one call: all of them or none. They stand on top of what is in their place, in the order you give. The text is Markdown: headings, lists, checklists (“- [ ]”), quotes, code, tables (“<br>” starts a new line in a cell), dividers (“---”), and links, to a website as [words](https://…) and to a Page as [its title](/pages/<id>). A Workspace, a chat and a file have such an address too. A quote whose first line starts with an emoji is a callout: “> 💡 …”. ${aboutFiles} ${aboutViews} With \`database\` it makes a Database; a Page \`in\` a Database is a new row of it, and may have \`values\`. It doesn't ask the person first; they see the Pages at once.`,
    readOnly: false,
    run: async ({ pages: wanted }) => {
      const texts = await placed(
        tools,
        wanted.map(({ text = "" }, index) => ({ about: `Page ${index + 1} of these`, text })),
      );
      const asked = wanted.map((each, index) => ({ ...each, text: texts[index]! }));
      const { all, done } = inOneGo(tools, (pages) => {
        const views = viewWords(tools, () => []);
        const made = asked
          .map((each, index) => ({ ...each, about: `Page ${index + 1} of these` }))
          // Each goes on top, so the first comes last.
          .toReversed()
          .map(({ title, text, icon, in: where, database, values = {}, about }) =>
            part(about, () => {
              if (database && text.trim() !== "") {
                throw new ToolRefusal("A Database has no text of its own. Leave `text` out.");
              }
              const doc = docOf(readMarkdown(text.replaceAll(/^\s*\n|\s+$/g, ""), views));
              refuseUnseenLinks(sight, doc);
              refuseUnseenViews(tools, doc);
              const place = sight.place(where);
              const around = setupAround(databases, place);
              if (!around && Object.keys(values).length > 0) {
                throw new ToolRefusal(
                  "Only a row has values: put it `in` a Database, or leave `values` out.",
                );
              }
              const given = around ? valuesGiven(around, values, { today: today(), sight }) : [];
              const setup = database && setupGiven(database.properties, sight);
              const held = Object.fromEntries(
                given.map(({ property, value }) => [property.id, value]),
              );
              const page = pages.create({
                ...place,
                title: asTitle(title),
                icon: iconIn(icon ?? null),
                doc,
                setup,
                values: held,
              });
              const knows: KnownPage = {
                title: page.title,
                text: doc,
                values: around && knownValues(around, databases.values(page.id), { cut: false }),
                setup: databases.setup(page.id) ?? undefined,
              };
              return { page, doc, setup, given, knows };
            }),
          )
          .toReversed();
        const seen = sight.pages();
        const now = places();
        return {
          all: seen,
          done: made.map(({ page, doc, setup, given, knows }): Done & { knows: KnownPage } => {
            const values = valuesForChat(given, titlesFor(tools));
            const change: ToolPageChange = {
              type: "created",
              in: now.of(page, seen),
              ...startOf(doc),
              ...(setup
                ? { properties: setup.properties.map(({ name, type }) => ({ name, type })) }
                : {}),
              ...(values.length > 0 ? { values } : {}),
            };
            return { page, change, knows };
          }),
        };
      });
      for (const { page, knows } of done) known.set(page.id, knows);
      wroteOn(done.map(({ page }) => page.id));
      await rememberLines(tools, new Map(done.map(({ page }) => [page.id, null])));
      return answered(
        "Made. You know what they say, so you can change them right away.",
        done,
        all,
      );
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
    const to = linkTargetOf(node);
    return to ? `[Link](${linkAddressOf(to)})` : "";
  });
  const text = shown.length > 0 ? shown : readMarkdown(start);
  return {
    text: text.map((block) => block.toJSON() as PageDoc),
    format: pageFormat,
    cut: shown.length < doc.childCount,
  };
}
