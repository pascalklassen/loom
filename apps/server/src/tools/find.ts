// Claude's Find: looks for Pages by their words, as Search does, or lists them as
// they stand in the tree.

import {
  counted,
  pagesByHolder,
  pagesFromTheTop,
  pagesUnder,
  pageTitle,
  resultsAtOnce,
  rowsIn,
  type Page,
  type RowValues,
} from "@loom/contract";
import { loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import type { Search } from "../search/search.ts";
import { asContent, linkTo } from "./content.ts";
import type { Places } from "./place.ts";
import { knownValues, linksSeen, rowOf, rowsWhere, valuesInLine } from "./row-values.ts";
import type { SessionTools } from "./session-tools.ts";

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
      "Finds Pages: what the person keeps in Loom, such as notes, specs and decisions. With `words` it searches titles and text, the best match first: parts of words match, and every word has to be there, so try fewer or other words when nothing comes. Without `words` it lists the Pages as they are arranged. With `in` it looks only inside that one Page; in a Database that is its rows, and `where` picks those whose values fit. Read a Page for all of its text.",
    readOnly: true,
    run: ({ words = "", in: inside, where, after = 0 }) => {
      const seen = sight.pages();
      const parent = inside === undefined ? null : sight.page(inside);
      const setup = parent && databases.setup(parent.id);
      if (where && !setup) {
        throw new ToolRefusal("`where` needs `in` with the address of a Database.");
      }
      const held = setup ? databases.valuesOfRows(parent.id) : new Map<string, RowValues>();
      const valuesOf = ({ id }: Page) => held.get(id) ?? {};
      let pages = parent ? pagesUnder(seen, parent.id) : seen;
      if (setup && where) {
        const fits = rowsWhere(setup, where, { today: today(), sight });
        pages = rowsIn(seen, parent).filter((row) => fits(valuesOf(row)));
      }
      const linkOf = linksSeen(sight);
      const about = (page: Page) => {
        const values = setup && valuesInLine(setup, valuesOf(page), linkOf);
        return values ? ` (${values})` : "";
      };
      const asFarAsSeen = (page: Page) => sight.asFarAsSeen(page);
      const looked: LookedThrough = { seen, pages, parent, after, about, asFarAsSeen };
      const { shown, ...answered } =
        words.trim() === ""
          ? listed(looked, places())
          : matched({ ...looked, linked: sight.linked() }, words, search, places());
      for (const page of shown) {
        const isRow = setup && page.parentId === parent.id;
        known.saw(page, isRow ? knownValues(setup, valuesOf(page), { cut: true }) : undefined);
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
    linked,
    pages,
    parent,
    after,
    about,
    asFarAsSeen,
  }: LookedThrough & {
    /** Those whose titles it may know from a link. */
    linked: ReadonlyMap<string, Page>;
  },
  words: string,
  search: Search,
  places: Places,
): Looked {
  const results = search.findPages(words, pages, linked);
  if (results.length === 0) {
    const where = parent ? `inside that Page${asFarAsSeen(parent)}` : "of those this chat sees";
    return { text: `No Page ${where} has all of these words.`, shown: [], found: 0 };
  }
  const shown = results.slice(after, after + resultsAtOnce);
  const lines = shown.map(({ page, passage }) => {
    const line = `- ${linkTo(page)}${about(page)}, in ${places.of(page, seen)}`;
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
 * under it. The rows of a Database are only counted, unless they are asked for.
 */
function listed(
  { pages, parent, after, about, asFarAsSeen }: LookedThrough,
  places: Places,
): Looked {
  const held = pagesByHolder(pages);
  const depths = new Map<Page, number>();
  let databaseAt = Infinity;
  for (const { page, depth } of pagesFromTheTop(pages)) {
    if (depth > databaseAt) continue;
    databaseAt = page.database ? depth : Infinity;
    depths.set(page, depth);
  }
  const lines: { page: Page; line: string }[] = [];
  for (const together of places.byHolder([...depths.keys()])) {
    const first = lines.length;
    for (const page of together) {
      const rows = page.database
        ? `: a Database, ${counted(held.get(page.id)?.length ?? 0, "row")}${asFarAsSeen(page)}`
        : "";
      const line = `${"  ".repeat(depths.get(page)!)}- ${linkTo(page)}${rows}${about(page)}`;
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
