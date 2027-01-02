// Claude's Find: looks for Pages by their words, as Search does, or lists them as
// they stand in the tree.

import {
  counted,
  pagesAbove,
  pagesByHolder,
  pagesFromTheTop,
  pagesUnder,
  pageTitle,
  resultsAtOnce,
  rowsIn,
  templatesOf,
  type LinkTarget,
  type LoomToolInput,
  type Page,
  type RowValues,
  type ViewSettings,
} from "@loom/contract";
import { groupsFrom, plainView, rowsOf } from "@loom/databases";
import { loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import type { Search } from "../search/search.ts";
import { dayAt, momentAt } from "../today.ts";
import { asContent, linkToPage, titleIn } from "./content.ts";
import { listOthers } from "./list-others.ts";
import { openTasksSeen } from "./open-tasks-seen.ts";
import type { Places } from "./place.ts";
import {
  asTemplate,
  knownValues,
  linksSeen,
  rowOf,
  rowsWhere,
  valuesInLine,
} from "./row-values.ts";
import type { SessionTools } from "./session-tools.ts";
import type { Sight } from "./sight.ts";
import { seenByView } from "./view-seen.ts";
import { settingsGiven } from "./view-settings.ts";
import { totalsForAgent } from "./view-totals.ts";

type Asked = LoomToolInput<"find">;

/** How many lines a list of Pages has at once. */
const listedAtOnce = 100;

export function findTool({
  sight,
  search,
  places,
  known,
  databases,
  today,
  trash,
  pages: kept,
}: Pick<
  SessionTools,
  "pages" | "sight" | "search" | "places" | "known" | "databases" | "today" | "trash"
>): AgentTool {
  return loomTool("find", {
    description:
      "Finds Pages: what the person keeps in Loom, such as notes, specs and decisions. With `words` it searches titles and text, the best match first: parts of words match, and every word has to be there, so try fewer or other words when nothing comes. Without `words` it lists the Pages as they are arranged, of a Database's rows only how many there are. With `in` it looks only inside that one Page. In a Database that is its rows: `where` picks those whose values fit, `sorts` orders them, and `totals` adds them up, so have Loom count and add instead of reading all rows for it. `tasks` has what is open or due in all Databases, `changedSince` what is new, and `list` the Trash, the chats and the Workspaces. A Template, which new Pages can be made from with create, is marked as one, and so is the Database that keeps the daily notes. Read a Page for all of its text.",
    readOnly: true,
    run: ({ after = 0, ...asked }) => {
      const { list } = asked;
      if (list !== undefined) {
        const other = Object.keys(asked).find((name) => name !== "list" && name !== "words");
        if (other === undefined) return listOthers({ sight, trash }, { ...asked, list, after });
        throw new ToolRefusal(
          `\`list\` goes with \`words\` and \`after\` alone, not with \`${other}\`.`,
        );
      }
      const seen = sight.pages();
      const parent = asked.in === undefined ? null : sight.page(asked.in);
      const inside = parent ? pagesUnder(seen, parent.id) : seen;
      const named = (pages: readonly Page[]) =>
        pages.map((page) => ({ id: page.id, title: pageTitle(page), ...rowOf(seen, page) }));
      if (asked.tasks) {
        refuseBesideTasks(asked);
        const { tasks, undated } = openTasksSeen({ sight, databases, today }, inside, {
          ...asked.tasks,
          places: places(),
        });
        const shown = tasks.slice(after, after + listedAtOnce);
        for (const { page, values } of shown) known.saw(page, values);
        const { text, found } = answer(
          "the first due first",
          shown.map(lineOfTask(places(), seen)),
          {
            found: tasks.length,
            pages: shown.map(({ page }) => page),
            next: after + shown.length,
            what: "open Task",
          },
        );
        const unsaid = `${counted(undated, "more open Task")} go by a Formula that reads Pages this chat doesn't see, so when they are due can't be said.`;
        return {
          text: undated > 0 ? `${text}\n${unsaid}` : text,
          found,
          pages: named(shown.map(({ page }) => page)),
        };
      }
      const { words = "", where, match = "all", sorts, totals, groups, changedSince } = asked;
      const held = parent?.database
        ? databases.valuesOfRows(parent.id)
        : new Map<string, RowValues>();
      const worked = parent && databases.workedOut(parent.id, { sees: sight.seeing(), held });
      const ofRows = Object.entries({ where, match: asked.match, sorts, totals, groups });
      const [ofRow] = ofRows.find(([, given]) => given !== undefined) ?? [];
      if (ofRow !== undefined && !worked) {
        throw new ToolRefusal(`\`${ofRow}\` needs \`in\` with the address of a Database.`);
      }
      let pages = inside;
      let view: ViewSettings = { ...plainView, shown: [] };
      if (worked && ofRow !== undefined) {
        const reading = { today: today(), sight };
        pages = rowsIn(seen, parent);
        if (where) pages = pages.filter(rowsWhere(worked, { where, match }, reading));
        const { setup } = worked;
        const byView = seenByView({ databases, sight }, parent.id);
        view = {
          ...view,
          ...settingsGiven({ sorts, totals, groups }, { setup, was: view, seen: byView }),
        };
        const { by } = groupsFrom(setup, view);
        if (by) byView.refuseUnseen(by);
        if (sorts) {
          const { valuesOf } = worked;
          pages = rowsOf(pages, { setup, view, valuesOf, today: today() });
        }
      }
      if (changedSince !== undefined) {
        pages = pages.filter(({ updatedAt }) => dayAt(updatedAt) >= changedSince);
        if (!sorts) pages = pages.toSorted((a, b) => b.updatedAt - a.updatedAt);
      }
      const isSearch = words.trim() !== "";
      const isNamed = isNamedBy(sight);
      if (worked && (totals || groups)) {
        const over = isSearch
          ? search.findPages(words, pages, isNamed).map(({ page }) => page)
          : pages;
        const lines = totalsForAgent(view, {
          worked,
          today: today(),
          seen,
          database: parent,
          over,
        });
        const about = `${counted(over.length, "row")}${sight.asFarAsSeen(parent)}.`;
        return {
          text: [about, asContent(lines.join("\n"))].join("\n"),
          pages: [],
          found: over.length,
        };
      }
      const linkOf = linksSeen(sight);
      const about = (page: Page) => {
        const isRow = worked && page.parentId === parent.id;
        const values = isRow && valuesInLine(worked, page.id, linkOf);
        const changed =
          changedSince === undefined
            ? ""
            : `, changed ${momentAt(page.updatedAt).replace("T", " at ")}`;
        return `${page.database && kept.keepsDailyNotes(page.id) ? ", keeps the daily notes" : ""}${values ? ` (${values})` : ""}${changed}`;
      };
      const looked: LookedThrough = {
        seen,
        pages,
        parent,
        after,
        about,
        asFarAsSeen: (page) => sight.asFarAsSeen(page),
        order: sorts
          ? "sorted as you asked"
          : changedSince === undefined
            ? undefined
            : "the last changed first",
      };
      const { shown, ...answered } = isSearch
        ? matched({ ...looked, isNamed }, words, search, places())
        : looked.order === undefined
          ? listed(looked, places())
          : inOrder(looked, places());
      for (const page of shown) {
        const isRow = worked && page.parentId === parent.id;
        const values = isRow && knownValues(worked.setup, held.get(page.id) ?? {}, { cut: true });
        known.saw(page, values || undefined);
      }
      return { ...answered, pages: named(shown) };
    },
  });
}

/** What is asked of all Tasks goes by their days alone: nothing else is passed over in silence. */
function refuseBesideTasks(asked: Omit<Asked, "after">): void {
  const [other] =
    Object.entries(asked).find(
      ([name, given]) => name !== "tasks" && name !== "in" && given !== undefined,
    ) ?? [];
  if (other === undefined) return;
  throw new ToolRefusal(
    `\`tasks\` goes with \`in\` and \`after\` alone, not with \`${other}\`. To ask more of the rows of one Database, give it as \`in\`, without \`tasks\`.`,
  );
}

const lineOfTask =
  (places: Places, seen: readonly Page[]) =>
  ({ page, about }: { page: Page; about: string }): string =>
    `- ${linkToPage(page)}${about}, in ${places.of(page, seen)}`;

function isNamedBy(sight: Sight) {
  const nameOf = sight.linkNames();
  return (to: LinkTarget) => nameOf(to) !== null;
}

interface LookedThrough {
  /** All the Session sees, for the words on where a Page is. */
  seen: readonly Page[];
  pages: readonly Page[];
  /** Only what is inside this Page. */
  parent: Page | null;
  /** Those the agent has already. */
  after: number;
  /** What a row of the Database looked in holds, in words; "" for any other Page. */
  about: (page: Page) => string;
  /** What to say of how many Pages are in one: they may be only those the Session sees. */
  asFarAsSeen: (within: Page) => string;
  /** What `pages` are in order by, in words; undefined as they are arranged. */
  order: string | undefined;
}

/** What a look through the Pages gives: words for the agent, and the Pages they name. */
interface Looked {
  text: string;
  shown: readonly Page[];
  /** How many there are in all. */
  found: number;
}

function matched(
  {
    seen,
    isNamed,
    pages,
    parent,
    after,
    about,
    asFarAsSeen,
    order,
  }: LookedThrough & {
    /** Whether a link says to it what it leads to. */
    isNamed: (to: LinkTarget) => boolean;
  },
  words: string,
  search: Search,
  places: Places,
): Looked {
  const results = search.findPages(words, pages, isNamed);
  if (order !== undefined) {
    const nth = new Map(pages.map(({ id }, index) => [id, index]));
    results.sort((a, b) => nth.get(a.page.id)! - nth.get(b.page.id)!);
  }
  if (results.length === 0) {
    const where = parent ? `inside that Page${asFarAsSeen(parent)}` : "of those this chat sees";
    return { text: `No Page ${where} has all of these words.`, shown: [], found: 0 };
  }
  const shown = results.slice(after, after + resultsAtOnce);
  const lines = shown.map(({ page, passage }) => {
    const line = `- ${linkToPage(page)}${asTemplate(page)}${about(page)}, in ${places.of(page, seen)}`;
    const around = passage();
    return around === null ? line : `${line}\n  ${around}`;
  });
  return answer(order ?? "the best match first", lines, {
    found: results.length,
    pages: shown.map(({ page }) => page),
    next: after + shown.length,
  });
}

/** One after the other, each with where it is, but for the rows of the Database looked in. */
function inOrder(looked: LookedThrough, places: Places): Looked {
  const { seen, pages, parent, after, about, order = "" } = looked;
  if (pages.length === 0) return noneIn(looked);
  const shown = pages.slice(after, after + listedAtOnce);
  const lines = shown.map((page) => {
    const isRow = parent?.database && page.parentId === parent.id;
    const where = isRow ? "" : `, in ${places.of(page, seen)}`;
    return `- ${linkToPage(page)}${asTemplate(page)}${about(page)}${where}`;
  });
  return answer(order, lines, { found: pages.length, pages: shown, next: after + shown.length });
}

function noneIn({ parent, asFarAsSeen, order }: LookedThrough): Looked {
  const text = !parent
    ? order === undefined
      ? "This chat sees no Pages yet."
      : "No Page that this chat sees fits."
    : asFarAsSeen(parent)
      ? `This chat sees no ${parent.database ? "row of that Database that fits" : "Pages inside that one"}.`
      : parent.database
        ? "No row of that Database fits, or it has none yet."
        : order === undefined
          ? "There are no Pages inside that one."
          : "No Page inside that one fits.";
  return { text, shown: [], found: 0 };
}

/**
 * The Pages as the tree has them: by what holds them, each with those inside it
 * under it. The rows of a Database are only counted, unless they are asked for; but
 * a Database that is somewhere in a row is listed under the one it is in.
 */
function listed(looked: LookedThrough, places: Places): Looked {
  const { pages, parent, after, about, asFarAsSeen } = looked;
  const held = pagesByHolder(pages);
  const depths = new Map<Page, number>();
  /** Where in the Database it is listed under a Page is, for those in a row. */
  const inRow = new Map<Page, string>();
  let database: { page: Page; depth: number } | null = null;
  for (const { page, depth } of pagesFromTheTop(pages)) {
    if (database && depth > database.depth) {
      if (!page.database || page.template !== undefined) continue;
      const above = pagesAbove(pages, page);
      const way = above.slice(above.indexOf(database.page) + 1).map(titleIn);
      inRow.set(page, way.length === 0 ? ", one of its rows" : `, in its row ${way.join(" › ")}`);
      depths.set(page, database.depth + 1);
    } else {
      database = page.database ? { page, depth } : null;
      depths.set(page, depth);
    }
  }
  const inIt = (page: Page) => {
    if (page.block) return ": a Custom block";
    if (!page.database) return "";
    const templates = templatesOf(held.get(page.id) ?? [], { databaseId: page.id }).length;
    const rows = counted((held.get(page.id)?.length ?? 0) - templates, "row");
    return `: a Database, ${rows}${asFarAsSeen(page)}${templates > 0 ? `, ${counted(templates, "Template")}` : ""}${inRow.get(page) ?? ""}`;
  };
  const lines: { page: Page; line: string }[] = [];
  for (const together of places.byHolder([...depths.keys()])) {
    const first = lines.length;
    for (const page of together) {
      const line = `${"  ".repeat(depths.get(page)!)}- ${linkToPage(page)}${asTemplate(page)}${inIt(page)}${about(page)}`;
      lines.push({ page, line });
    }
    if (!parent) lines[first]!.line = `${places.holder(together[0]!)}:\n${lines[first]!.line}`;
  }
  if (lines.length === 0) return noneIn(looked);
  const shown = lines.slice(after, after + listedAtOnce);
  return answer(
    "as they are arranged",
    shown.map(({ line }) => line),
    {
      found: lines.length,
      pages: shown.map(({ page }) => page),
      next: after + shown.length,
    },
  );
}

function answer(
  order: string,
  lines: readonly string[],
  {
    pages,
    found,
    next,
    what = "Page",
  }: { pages: readonly Page[]; found: number; next: number; what?: string },
): Looked {
  const left = found - next;
  const text = [`${counted(found, what)}, ${order}.`];
  if (lines.length > 0) text.push(asContent(lines.join("\n")));
  if (left > 0) text.push(`${left} more: call find again with after: ${next}.`);
  return { text: text.join("\n"), shown: pages, found };
}
