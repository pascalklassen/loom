// Claude's Find: looks for Pages by their words, as Search does, or lists them as
// they stand in the tree.

import {
  pagesByHolder,
  pagesUnder,
  pageTitle,
  resultsAtOnce,
  rowsIn,
  type LinkTarget,
  type Page,
  type RowValues,
} from "@loom/contract";
import { loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import type { Search } from "../search/search.ts";
import { asContent, linkToPage } from "./content.ts";
import type { Places } from "./place.ts";
import { knownValues, rowOf, rowsWhere, valuesInLine } from "./row-values.ts";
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
        const fits = rowsWhere(setup, where, today());
        pages = rowsIn(seen, parent).filter((row) => fits(valuesOf(row)));
      }
      const about = (page: Page) => {
        const values = setup && valuesInLine(setup, valuesOf(page));
        return values ? ` (${values})` : "";
      };
      const looked: LookedThrough = { seen, pages, parent, after, about };
      const { shown, ...answered } =
        words.trim() === ""
          ? listed(looked, places())
          : matched({ ...looked, isNamed: isNamedBy(sight) }, words, search, places());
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
}

/** What a look through the Pages gives: words for the agent, and the Pages they name. */
interface Looked {
  text: string;
  shown: readonly Page[];
  /** How many there are in all. */
  found: number;
}

const count = (pages: number) => (pages === 1 ? "1 Page" : `${pages} Pages`);

function matched(
  {
    seen,
    isNamed,
    pages,
    parent,
    after,
    about,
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
    const where = parent ? "inside that Page" : "of those this chat sees";
    return { text: `No Page ${where} has all of these words.`, shown: [], found: 0 };
  }
  const shown = results.slice(after, after + resultsAtOnce);
  const lines = shown.map(({ page, passage }) => {
    const line = `- ${linkToPage(page)}${about(page)}, in ${places.of(page, seen)}`;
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
function listed({ pages, parent, after, about }: LookedThrough, places: Places): Looked {
  const held = pagesByHolder(pages);
  const ids = new Set(pages.map(({ id }) => id));
  const lines: { page: Page; line: string }[] = [];
  const add = (page: Page, depth: number) => {
    const inside = held.get(page.id) ?? [];
    const rows = page.database
      ? `: a Database, ${inside.length === 1 ? "1 row" : `${inside.length} rows`}`
      : "";
    lines.push({ page, line: `${"  ".repeat(depth)}- ${linkToPage(page)}${rows}${about(page)}` });
    if (!page.database) for (const each of inside) add(each, depth + 1);
  };
  const tops = pages
    .filter(({ parentId }) => parentId === null || !ids.has(parentId))
    .toSorted((a, b) => a.position - b.position);
  for (const together of places.byHolder(tops)) {
    const first = lines.length;
    for (const page of together) add(page, 0);
    if (!parent) lines[first]!.line = `${places.holder(together[0]!)}:\n${lines[first]!.line}`;
  }
  if (lines.length === 0) {
    return {
      text: parent?.database
        ? "No row of that Database fits, or it has none yet."
        : parent
          ? "There are no Pages inside that one."
          : "This chat sees no Pages yet.",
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
  const text = [`${count(found)}, ${order}.`];
  if (lines.length > 0) text.push(asContent(lines.join("\n")));
  if (left > 0) text.push(`${left} more: call find again with after: ${next}.`);
  return { text: text.join("\n"), shown: pages, found };
}
