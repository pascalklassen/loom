// Claude's Read: what one Page says, a long one in parts.

import {
  counted,
  linkAddressOf,
  pageAddressOf,
  pageTitle,
  rowsIn,
  type DatabaseSetup,
  type Page,
  type RowValues,
} from "@loom/contract";
import { fileLinksIn, linksIn } from "@loom/pages";
import { pageMarkdown } from "@loom/pages/markdown";
import type { Node } from "@tiptap/pm/model";
import { loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import { PageError } from "../pages/page-error.ts";
import type { Pages } from "../pages/pages.ts";
import { asContent, titleIn } from "./content.ts";
import {
  knownValues,
  linksSeen,
  propertiesForAgent,
  rowOf,
  rowsAsTable,
  setupAround,
  valuesAsList,
  type LinkOf,
} from "./row-values.ts";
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
  databases,
  places,
  known,
}: Pick<SessionTools, "sight" | "pages" | "databases" | "places" | "known">): AgentTool {
  return loomTool("read", {
    description:
      "Reads one Page: its title, where it is, and its text as Markdown. Of a row it gives the values of its Properties too, and a Database as a table of its rows, in the person's order. What is long comes in parts; the answer says how many there are.",
    readOnly: true,
    run: async ({ page: address, part = 1 }) => {
      const linked = fileLinksIn(textOf(pages, sight.page(address).id));
      const files = await sight.filesNow(linked);
      // From here on it is as it stands at this moment.
      const page = sight.page(address);
      const seen = sight.pages();
      const setup = databases.setup(page.id);
      const around = setupAround(databases, page);
      const doc = textOf(pages, page.id);
      const linkOf = linksSeen(sight);
      const rows = setup ? rowsIn(seen, page) : [];
      const held = setup ? databases.valuesOfRows(page.id) : new Map<string, RowValues>();
      const { parts, shown } = setup
        ? tableInParts(setup, rows, {
            about: propertiesForAgent(setup, seen),
            valuesOf: (row) => held.get(row.id) ?? {},
            linkOf,
          })
        : { parts: inParts(pageMarkdown(doc, sight.linkWords(files))), shown: [] };
      const text = parts[part - 1];
      if (text === undefined) {
        throw new ToolRefusal(
          parts.length === 1
            ? "This Page has only one part."
            : `This Page has only ${parts.length} parts.`,
        );
      }
      const values = around ? databases.values(page.id) : {};
      known.set(page.id, {
        title: page.title,
        text: doc,
        values: around && knownValues(around, values, { cut: false }),
        setup: setup ?? undefined,
      });
      for (const row of shown[part - 1] ?? []) {
        known.saw(row, knownValues(setup!, held.get(row.id) ?? {}, { cut: true }));
      }
      const inside = setup ? 0 : seen.filter(({ parentId }) => parentId === page.id).length;
      const head = [
        `${pageAddressOf(page.id)}, last changed ${new Date(page.updatedAt).toISOString()}.`,
        ...(page.icon === null ? [] : [`Its icon is ${page.icon}.`]),
        ...(setup
          ? [`It is a Database with ${rows.length === 1 ? "1 row" : `${rows.length} rows`}.`]
          : []),
        ...(parts.length > 1 ? [`Part ${part} of ${parts.length}.`] : []),
        ...(inside > 0
          ? [
              `${counted(inside, "Page")} ${inside === 1 ? "is" : "are"} inside it: find lists them.`,
            ]
          : []),
      ];
      const title = [
        `# ${titleIn(page)}\nIn ${places().of(page, seen)}`,
        ...(around && around.properties.length > 0 ? [valuesAsList(around, values, linkOf)] : []),
      ].join("\n\n");
      const workspaces = sight.workspacesBehind(
        linksIn(doc).filter((to) => text.includes(`](${linkAddressOf(to)})`)),
      );
      const behind =
        workspaces.length > 0
          ? `\nWorkspaces it links to, and how they are now:\n${asContent(workspaces.join("\n"))}`
          : "";
      const more =
        part < parts.length
          ? `\n${setup ? "The table" : "The text"} goes on: call read again with part: ${part + 1}.`
          : "";
      return {
        text: `${head.join(" ")}\n${asContent(`${title}\n\n${text || "(It has no text yet.)"}`)}${behind}${more}`,
        pages: [{ id: page.id, title: pageTitle(page), ...rowOf(seen, page) }],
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

/** A Database's rows in parts, each a table by itself, and which rows each part has. */
function tableInParts(
  setup: DatabaseSetup,
  rows: readonly Page[],
  {
    about,
    valuesOf,
    linkOf,
  }: {
    /** What comes before the first part. */
    about: string;
    valuesOf: (row: Page) => RowValues;
    linkOf: LinkOf;
  },
): { parts: string[]; shown: Page[][] } {
  if (rows.length === 0) return { parts: [`${about}\n\n(It has no rows yet.)`], shown: [[]] };
  const { head, lines } = rowsAsTable(setup, rows, valuesOf, linkOf);
  const parts: { text: string; rows: Page[] }[] = [];
  for (const [index, line] of lines.entries()) {
    let part = parts.at(-1);
    if (!part || part.text.length + line.length > partLength) {
      part = { text: parts.length === 0 ? `${about}\n\n${head}` : head, rows: [] };
      parts.push(part);
    }
    part.text += `\n${line}`;
    part.rows.push(rows[index]!);
  }
  return { parts: parts.map(({ text }) => text), shown: parts.map((part) => part.rows) };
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
