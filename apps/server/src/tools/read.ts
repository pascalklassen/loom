// Claude's Read: what one Page says, a long one in parts.

import {
  counted,
  isTemplate,
  linkAddressOf,
  outsideTemplates,
  pageAddressOf,
  pageTitle,
  rowsIn,
  type Page,
  type RowValues,
} from "@loom/contract";
import {
  filesHeld,
  propertiesOf,
  repeatOf,
  statusOf,
  valueInWords,
  viewNamed,
  viewsOf,
} from "@loom/databases";
import { blocksUnder, fileLinksIn, linksIn, titledBlocks, type NameOf } from "@loom/pages";
import { pageMarkdown } from "@loom/pages/markdown";
import { Fragment, type Node } from "@tiptap/pm/model";
import { loomTool, ToolRefusal, type AgentTool, type ToolAnswer } from "../agents/agent-tool.ts";
import { PageError } from "../pages/page-error.ts";
import type { Pages } from "../pages/pages.ts";
import { asContent, linkToPage, oneLine, titleIn } from "./content.ts";
import { coverForAgent } from "./cover.ts";
import { styleForAgent } from "./page-look.ts";
import { guideTo } from "./guides.ts";
import type { Known } from "./known-pages.ts";
import { lookAtBlock } from "./look-at-block.ts";
import { lookAtPage } from "./look-at-page.ts";
import type { Places } from "./place.ts";
import { readAttachment } from "./read-attachment.ts";
import {
  knownValues,
  linksSeen,
  propertiesForAgent,
  rowOf,
  setupAround,
  repeatForAgent,
  templatesForAgent,
  valuesAsList,
} from "./row-values.ts";
import type { SessionTools } from "./session-tools.ts";
import {
  partIn,
  rowsOfView,
  rowsOfViews,
  textInParts,
  tableInParts,
  type RowTold,
} from "./rows-in-parts.ts";
import { readVersion, readVersions } from "./read-versions.ts";
import { howItIsDoing, type Sight } from "./sight.ts";
import { titleTold } from "./template-titles.ts";
import { totalsForAgent } from "./view-totals.ts";
import { viewForAgent, viewsForAgent } from "./view-words.ts";
import { viewWords } from "./views-in-text.ts";

export function readTool(
  tools: Pick<
    SessionTools,
    | "sight"
    | "pages"
    | "databases"
    | "places"
    | "known"
    | "hasRead"
    | "attachments"
    | "texts"
    | "message"
    | "today"
    | "pictures"
  >,
): AgentTool {
  const { sight, pages, databases, places, known } = tools;
  return loomTool("read", {
    description:
      "Reads one Page: its title, where it is, and its text as Markdown. Of a row it gives the values of its Properties too, and a Database with its Properties and Views, then as a table of all its rows in the order by hand: the person puts them in it, so the top one is what they mean by the first. `view` gives what one of its Views shows instead. The Tasks that link to a Page come after its text. A View of a Database in a Page's text is a block of code in the language “view”, and the rows it shows now come after the text; `rows: false` leaves them out, and `under` gives one section alone. What is long comes in parts; the answer says how many there are. The pictures and files of a Page are lines with an address, and those a row holds for a Property links, /attachments/…: with that as `attachment` you see the picture, or get the text of the PDF or text file. So you do for what came with a message of the person's, without a `page`.",
    readOnly: true,
    run: async (given) => {
      const { page: address, attachment, look, part = 1, under, rows: withRows = true } = given;
      if (given.guide !== undefined) {
        if (Object.keys(given).length > 1) {
          throw new ToolRefusal("A `guide` comes alone. Read the Page with a call of its own.");
        }
        return { text: guideTo(given.guide) };
      }
      if (address === undefined) {
        if (attachment === undefined) {
          throw new ToolRefusal("Name the Page to read, by its address: /pages/<id>.");
        }
        return readAttachment(tools, { of: tools.message, attachment, part });
      }
      const asked = sight.page(address);
      if (look && under !== undefined) {
        throw new ToolRefusal(
          "`look` shows the whole Page: leave `under` out, and take a `part` of a long one.",
        );
      }
      if (given.view !== undefined) {
        const other = (["look", "attachment", "under", "rows"] as const).find(
          (name) => given[name] !== undefined,
        );
        if (other === undefined) return readView(tools, asked, { name: given.view, part });
        throw new ToolRefusal(`\`view\` gives the rows of one View: leave \`${other}\` out.`);
      }
      if (given.versions || given.version !== undefined) {
        const one = given.version === undefined ? "versions" : "version";
        const other = Object.keys(given).find((name) => !["page", "part", one].includes(name));
        if (other !== undefined) {
          throw new ToolRefusal(`\`${one}\` is about the Page's history: leave \`${other}\` out.`);
        }
        return given.version === undefined
          ? readVersions(tools, asked, part)
          : readVersion(tools, asked, { version: given.version, part });
      }
      if (look) return asked.block ? lookAtBlock(asked, tools) : lookAtPage(asked, tools, part);
      const before = textOf(pages, asked.id);
      if (attachment !== undefined) {
        const held = Object.values(databases.values(asked.id)).flatMap(filesHeld);
        return readAttachment(tools, { of: { page: asked, doc: before, held }, attachment, part });
      }
      const files = await sight.filesNow(fileLinksIn(before));
      // From here on it is as it stands at this moment.
      const page = sight.page(address);
      const seen = sight.pages();
      const sees = sight.seeing();
      const setup = databases.setup(page.id);
      const around = setupAround(databases, page);
      const doc = textOf(pages, page.id);
      const linkOf = linksSeen(sight);
      const rows = setup ? rowsIn(seen, page) : [];
      if (setup && under !== undefined) {
        throw new ToolRefusal(
          "A Database has no text of its own, so nothing stands `under` a title.",
        );
      }
      const asFarAsSeen = sight.asFarAsSeen(page);
      const none = asFarAsSeen ? "This chat sees no rows of it." : "It has no rows yet.";
      const noTable = rows.length === 0 ? none : "Its rows are left out.";
      const nameOf = sight.linkWords(files);
      const textAsked = under === undefined ? doc : underTitle(doc, under, nameOf);
      const held = setup ? databases.valuesOfRows(page.id) : new Map<string, RowValues>();
      const worked = setup && databases.workedOut(page.id, { sees, held });
      const { parts, shown } = worked
        ? tableInParts({
            about: `${propertiesForAgent(worked, seen)}\n${viewsForAgent(worked.setup, (view) => totalsForAgent(view, { worked, today: tools.today(), seen, database: page }))}${templatesForAgent(tools, worked.setup, page)}${rows.length === 0 || !withRows ? `\n\n(${noTable})` : ""}`,
            worked,
            rows: withRows ? rows : [],
            held,
            linkOf,
          })
        : textInParts(
            pageMarkdown(
              textAsked,
              nameOf,
              viewWords(tools, () => []),
            ),
            withRows ? rowsOfViews(tools, page, textAsked, linkOf) : [],
          );
      const text = partIn(parts, part);
      const values = around ? databases.values(page.id) : {};
      known.set(page.id, {
        title: page.title,
        text: doc,
        values: around && knownValues(around, values, { cut: false }),
        setup: setup ?? undefined,
      });
      if (under === undefined) tools.hasRead(page.id, part, parts.length);
      sawRows(known, shown[part - 1]);
      const inside = setup ? 0 : seen.filter(({ parentId }) => parentId === page.id).length;
      const head = [
        `${pageAddressOf(page.id)}, last changed ${new Date(page.updatedAt).toISOString()}.`,
        ...(page.icon === null ? [] : [`Its icon is ${page.icon}.`]),
        ...(page.style?.cover ? [coverForAgent(page.style.cover)] : []),
        ...[styleForAgent(page.style)].filter(Boolean),
        ...(page.wide ? ["It has all the width there is."] : []),
        ...(pages.keepsDailyNotes(page.id)
          ? ["It keeps the daily notes, one row for each day."]
          : []),
        ...(setup ? [`It is a Database with ${counted(rows.length, "row")}${asFarAsSeen}.`] : []),
        ...(page.block
          ? ["It is a Custom block: the person sees what its code draws, not this text."]
          : []),
        ...(page.locked
          ? [
              "The person locked it: its title, its look and its text can't be changed, and it can't be deleted, until they unlock it.",
            ]
          : []),
        ...(isTemplate(page)
          ? [
              "It is a Template: new Pages are made from it with create, and those that were stay as they are.",
              ...[titleTold(tools, page) ?? []].flat(),
              ...(around && repeatOf(around, page.id)
                ? [
                    `It ${repeatForAgent(tools, around, repeatOf(around, page.id)!)}. Those still to come follow it, where nobody changed them.`,
                  ]
                : []),
            ]
          : page.template === undefined
            ? []
            : [`It is in the Template ${pageAddressOf(page.template)}.`]),
        ...(under === undefined ? [] : ["This is only what stands under the title you named."]),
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
      const split =
        part === 1 && under === undefined
          ? tasksFrom(page, seen, { databases, places: places() })
          : "";
      const more =
        part < parts.length
          ? `\n${setup ? "The table" : "The text"} goes on: call read again with part: ${part + 1}.`
          : "";
      return {
        text: `${head.join(" ")}\n${asContent(`${title}\n\n${text || "(It has no text yet.)"}`)}${split}${behind}${more}`,
        pages: [{ id: page.id, title: pageTitle(page), ...rowOf(seen, page) }],
      };
    },
  });
}

/** What one View of a Database shows, without how the Database is set up: that the agent doesn't know by it. */
function readView(
  tools: Pick<SessionTools, "sight" | "databases" | "places" | "known" | "today">,
  page: Page,
  { name, part }: { name: string; part: number },
): ToolAnswer {
  const { sight, databases, places, known } = tools;
  const held = databases.setup(page.id);
  if (!held) throw new ToolRefusal("`view` needs as `page` the address of a Database.");
  const setup = databases.gives(page.id, held);
  const view = viewNamed(name, setup);
  if (!view) {
    const names = viewsOf(setup).map((each) => `- ${each.name}`);
    throw new ToolRefusal(
      `This Database has no such View. It has these:\n${asContent(names.join("\n"))}`,
    );
  }
  const seen = sight.pages();
  const about = `# ${titleIn(page)}\nIn ${places().of(page, seen)}\n\n${viewForAgent(setup, view)}`;
  const told = rowsOfView(tools, { database: page, setup, view }, linksSeen(sight));
  const { parts, shown } = textInParts(about, told);
  const text = partIn(parts, part);
  known.saw(page);
  sawRows(known, shown[part - 1]);
  const more =
    part < parts.length ? `\nThe table goes on: call read again with part: ${part + 1}.` : "";
  return {
    text: `${pageAddressOf(page.id)}, one View of it alone.${parts.length > 1 ? ` Part ${part} of ${parts.length}.` : ""}\n${asContent(text)}${more}`,
    pages: [{ id: page.id, title: pageTitle(page), ...rowOf(seen, page) }],
  };
}

/** The agent knows by now what these rows hold, beside what it knew of them. */
function sawRows(known: Known, rows: readonly RowTold[] = []): void {
  for (const { row, of, values } of rows) {
    const others = [...(known.get(row.id)?.values ?? [])].filter(
      ([id]) => !of.some((property) => property.id === id),
    );
    known.saw(row, new Map([...others, ...values]));
  }
}

/** How many titles are named where none is the one asked for. */
const titlesNamed = 60;

/** What stands under a title; of several with that title, those under each. */
function underTitle(doc: Node, title: string, nameOf: NameOf): Node {
  const all = titledBlocks(doc, nameOf);
  const found = blocksUnder(all, title);
  // Only to be read: a tab without its tabs is no text a Page could have.
  if (found.length > 0) return doc.copy(Fragment.from(found.flatMap(({ blocks }) => blocks)));
  if (all.length === 0) {
    throw new ToolRefusal(
      "This Page's text has no headings, folding sections or tabs. Read all of it.",
    );
  }
  const titles = all.slice(0, titlesNamed).map((each) => `- ${oneLine(each.title)}`);
  const more = all.length - titles.length;
  throw new ToolRefusal(
    `Nothing in this Page has that title. These are there${more > 0 ? `, and ${more} more` : ""}:\n${asContent(titles.join("\n"))}`,
  );
}

/** How many Tasks are named that link to a Page. */
const tasksNamed = 100;

/** A line for each Task that links to the Page: what it was split into, and how that is doing. */
function tasksFrom(
  { id }: Page,
  seen: readonly Page[],
  { databases, places }: Pick<SessionTools, "databases"> & { places: Places },
): string {
  const linking = outsideTemplates(seen).filter(({ linksTo }) => linksTo.includes(id));
  const statuses = new Map(
    [...new Set(linking.map(({ parentId }) => parentId))].map((parentId) => {
      const setup = setupAround(databases, { parentId });
      return [parentId, setup && statusOf(setup)];
    }),
  );
  const lines = linking
    .toSorted((a, b) => a.position - b.position)
    .flatMap((task) => {
      const status = statuses.get(task.parentId);
      if (!status) return [];
      const held = databases.values(task.id)[status.id];
      const words = held === undefined ? "no status" : valueInWords(status, held);
      return [`- ${linkToPage(task)}: ${words}, in ${places.of(task, seen)}`];
    });
  if (lines.length === 0) return "";
  const more = lines.length - tasksNamed;
  if (more > 0) lines.splice(tasksNamed, more, `and ${more} more`);
  return `\nTasks that link to it, and how they are now:\n${asContent(lines.join("\n"))}`;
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

function textOf(pages: Pages, id: string): Node {
  try {
    return pages.read(id);
  } catch (error) {
    if (error instanceof PageError) throw new ToolRefusal(error.message);
    throw error;
  }
}
