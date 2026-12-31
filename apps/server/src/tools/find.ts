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
  type Page,
  type RowValues,
} from "@loom/contract";
import { loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import type { Search } from "../search/search.ts";
import { asContent, linkToPage, titleIn } from "./content.ts";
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

/** How many lines a list of Pages has at once. */
const listedAtOnce = 100;

export function findTool({
  sight,
  search,
  places,
  known,
  databases,
  today,
}: Pick<SessionTools, "sight" | "search" | "places" | "known" | "databases" | "today">): AgentTool {
  return loomTool("find", {
    description:
      "Finds Pages: what the person keeps in Loom, such as notes, specs and decisions. With `words` it searches titles and text, the best match first: parts of words match, and every word has to be there, so try fewer or other words when nothing comes. Without `words` it lists the Pages as they are arranged, of a Database's rows only how many there are. With `in` it looks only inside that one Page; in a Database that is its rows, and `where` picks those whose values fit. A Template, which new Pages can be made from with create, is marked as one. Read a Page for all of its text.",
    readOnly: true,
    run: ({ words = "", in: inside, where, after = 0 }) => {
      const seen = sight.pages();
      const parent = inside === undefined ? null : sight.page(inside);
      const held = parent?.database
        ? databases.valuesOfRows(parent.id)
        : new Map<string, RowValues>();
      const worked = parent && databases.workedOut(parent.id, { sees: sight.seeing(), held });
      if (where && !worked) {
        throw new ToolRefusal("`where` needs `in` with the address of a Database.");
      }
      let pages = parent ? pagesUnder(seen, parent.id) : seen;
      if (worked && where) {
        pages = rowsIn(seen, parent).filter(rowsWhere(worked, where, { today: today(), sight }));
      }
      const linkOf = linksSeen(sight);
      const about = (page: Page) => {
        const isRow = worked && page.parentId === parent.id;
        const values = isRow && valuesInLine(worked, page.id, linkOf);
        return values ? ` (${values})` : "";
      };
      const asFarAsSeen = (page: Page) => sight.asFarAsSeen(page);
      const looked: LookedThrough = { seen, pages, parent, after, about, asFarAsSeen };
      const { shown, ...answered } =
        words.trim() === ""
          ? listed(looked, places())
          : matched({ ...looked, isNamed: isNamedBy(sight) }, words, search, places());
      for (const page of shown) {
        const isRow = worked && page.parentId === parent.id;
        const values = isRow && knownValues(worked.setup, held.get(page.id) ?? {}, { cut: true });
        known.saw(page, values || undefined);
      }
      return {
        ...answered,
        pages: shown.map((page) => ({
          id: page.id,
          title: pageTitle(page),
          ...rowOf(seen, page),
        })),
      };
    },
  });
}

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
  }: LookedThrough & {
    /** Whether a link says to it what it leads to. */
    isNamed: (to: LinkTarget) => boolean;
  },
  words: string,
  search: Search,
  places: Places,
): Looked {
  const results = search.findPages(words, pages, isNamed);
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
  return answer("the best match first", lines, {
    found: results.length,
    pages: shown.map(({ page }) => page),
    next: after + shown.length,
  });
}

/**
 * The Pages as the tree has them: by what holds them, each with those inside it
 * under it. The rows of a Database are only counted, unless they are asked for; but
 * a Database that is somewhere in a row is listed under the one it is in.
 */
function listed(
  { pages, parent, after, about, asFarAsSeen }: LookedThrough,
  places: Places,
): Looked {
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
  if (lines.length === 0) {
    const none = !parent
      ? "This chat sees no Pages yet."
      : asFarAsSeen(parent)
        ? `This chat sees no ${parent.database ? "row of that Database that fits" : "Pages inside that one"}.`
        : parent.database
          ? "No row of that Database fits, or it has none yet."
          : "There are no Pages inside that one.";
    return {
      text: none,
      shown: [],
      found: 0,
    };
  }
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
  { pages, found, next }: { pages: readonly Page[]; found: number; next: number },
): Looked {
  const left = found - next;
  const text = [`${counted(found, "Page")}, ${order}.`];
  if (lines.length > 0) text.push(asContent(lines.join("\n")));
  if (left > 0) text.push(`${left} more: call find again with after: ${next}.`);
  return { text: text.join("\n"), shown: pages, found };
}
