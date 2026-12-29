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
  type Workspace,
  type WorkspaceState,
} from "@loom/contract";
import { propertiesOf, type WorkedOut } from "@loom/databases";
import { fileLinksIn, linksIn } from "@loom/pages";
import { pageMarkdown } from "@loom/pages/markdown";
import type { Node } from "@tiptap/pm/model";
import { loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import { PageError } from "../pages/page-error.ts";
import type { Pages } from "../pages/pages.ts";
import { inParts, partLength } from "../text-parts.ts";
import { dayAt } from "../today.ts";
import { asContent, titleIn } from "./content.ts";
import { readAttachment } from "./read-attachment.ts";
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
import type { Sight } from "./sight.ts";
import { viewsForAgent } from "./view-words.ts";

export function readTool(
  tools: Pick<
    SessionTools,
    "sight" | "pages" | "databases" | "places" | "known" | "attachments" | "texts" | "message"
  >,
): AgentTool {
  const { sight, pages, databases, places, known } = tools;
  return loomTool("read", {
    description:
      "Reads one Page: its title, where it is, and its text as Markdown. Of a row it gives the values of its Properties too, and a Database with its Properties and Views, then as a table of all its rows in the order by hand: the person puts them in it, so the top one is what they mean by the first. What is long comes in parts; the answer says how many there are. The pictures and files of a Page are lines with an address, /attachments/…: with that as `attachment` you see the picture, or get the text of the PDF or text file. So you do for what came with a message of the person's, without a `page`.",
    readOnly: true,
    run: async ({ page: address, attachment, part = 1 }) => {
      if (address === undefined) {
        if (attachment === undefined) {
          throw new ToolRefusal("Name the Page to read, by its address: /pages/<id>.");
        }
        return readAttachment(tools, { of: tools.message, attachment, part });
      }
      const asked = sight.page(address);
      const before = textOf(pages, asked.id);
      if (attachment !== undefined) {
        return readAttachment(tools, { of: { page: asked, doc: before }, attachment, part });
      }
      const files = await sight.filesNow(fileLinksIn(before));
      // From here on it is as it stands at this moment.
      const page = sight.page(address);
      const seen = sight.pages();
      const seeing = new Set(seen.map(({ id }) => id));
      const sees = (id: string) => seeing.has(id);
      const setup = databases.setup(page.id);
      const around = setupAround(databases, page);
      const doc = textOf(pages, page.id);
      const linkOf = linksSeen(sight);
      const rows = setup ? rowsIn(seen, page) : [];
      const held = setup ? databases.valuesOfRows(page.id) : new Map<string, RowValues>();
      const worked = setup && databases.workedOut(page.id, { sees, held });
      const { parts, shown } = worked
        ? tableInParts(worked, rows, {
            about: `${propertiesForAgent(worked, seen)}\n${viewsForAgent(worked.setup)}`,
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
        ...(around && propertiesOf(around).length > 0
          ? [valuesAsList(databases.workedOut(page.parentId!, { sees })!, page.id, linkOf)]
          : []),
        ...startedFrom(sight, page),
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

/** A line for each Workspace started from the Page, as the person sees them under its title. */
function startedFrom(sight: Sight, page: Page): string[] {
  const lines = sight
    .workspacesFrom(page)
    .map(
      ({ title, workspace }) =>
        `- ${titleIn({ title })}${workspace ? `: ${howItIsDoing(workspace)}` : ", in another Project"}`,
    );
  return lines.length === 0
    ? []
    : [`(Loom's own lines, no part of the text.) Workspaces started from it:\n${lines.join("\n")}`];
}

const stateWords: Record<WorkspaceState, string> = {
  creating: "being made",
  "setting-up": "its setup runs",
  "setup-failed": "its setup failed",
  open: "open",
  landing: "landing",
  closing: "closing",
  "close-failed": "couldn't be closed",
  closed: "closed without landing",
  failed: "couldn't be made",
};
const howItIsDoing = ({ state, landing }: Workspace): string =>
  landing ? `landed on ${dayAt(landing.at)}` : stateWords[state];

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
  worked: WorkedOut<DatabaseSetup>,
  rows: readonly Page[],
  {
    about,
    linkOf,
  }: {
    /** What comes before the first part. */
    about: string;
    linkOf: LinkOf;
  },
): { parts: string[]; shown: Page[][] } {
  if (rows.length === 0) return { parts: [`${about}\n\n(It has no rows yet.)`], shown: [[]] };
  const { head, lines } = rowsAsTable(worked, rows, linkOf);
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
