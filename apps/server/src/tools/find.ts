// Claude's Find: looks for Pages by their words, as Search does, or lists them as
// they stand in the tree.

import {
  pagesByHolder,
  pagesUnder,
  pageTitle,
  resultsAtOnce,
  type LinkTarget,
  type Page,
  type ToolPage,
} from "@loom/contract";
import { loomTool, type AgentTool } from "../agents/agent-tool.ts";
import type { Search } from "../search/search.ts";
import { asContent, linkToPage } from "./content.ts";
import type { Places } from "./place.ts";
import type { SessionTools } from "./session-tools.ts";
import type { Sight } from "./sight.ts";

/** How many lines a list of Pages has at once. */
const listedAtOnce = 100;

export function findTool({
  sight,
  search,
  places,
  known,
}: Pick<SessionTools, "sight" | "search" | "places" | "known">): AgentTool {
  return loomTool("find", {
    description:
      "Finds Pages: what the person keeps in Loom, such as notes, specs and decisions. With `words` it searches titles and text, the best match first: parts of words match, and every word has to be there, so try fewer or other words when nothing comes. Without `words` it lists the Pages as they are arranged. With `in` it looks only inside that one Page. Read a Page for all of its text.",
    readOnly: true,
    run: ({ words = "", in: inside, after = 0 }) => {
      const seen = sight.pages();
      const parent = inside === undefined ? null : sight.page(inside);
      const pages = parent ? pagesUnder(seen, parent.id) : seen;
      const { shown, ...answered } =
        words.trim() === ""
          ? listed({ seen, pages, parent, after }, places())
          : matched(
              { seen, isNamed: isNamedBy(sight), pages, parent, after },
              words,
              search,
              places(),
            );
      for (const page of shown) known.saw(page);
      return { ...answered, pages: shown.map(toolPage) };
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
}

/** What a look through the Pages gives: words for the agent, and the Pages they name. */
interface Looked {
  text: string;
  shown: readonly Page[];
  /** How many there are in all. */
  found: number;
}

const toolPage = (page: Page): ToolPage => ({ id: page.id, title: pageTitle(page) });
const count = (pages: number) => (pages === 1 ? "1 Page" : `${pages} Pages`);

function matched(
  {
    seen,
    isNamed,
    pages,
    parent,
    after,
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
    const line = `- ${linkToPage(page)}, in ${places.of(page, seen)}`;
    const around = passage();
    return around === null ? line : `${line}\n  ${around}`;
  });
  return answer("the best match first", lines, {
    found: results.length,
    pages: shown.map(({ page }) => page),
    next: after + shown.length,
  });
}

/** The Pages as the tree has them: by what holds them, each with those inside it under it. */
function listed({ pages, parent, after }: LookedThrough, places: Places): Looked {
  const held = pagesByHolder(pages);
  const ids = new Set(pages.map(({ id }) => id));
  const lines: { page: Page; line: string }[] = [];
  const add = (page: Page, depth: number) => {
    lines.push({ page, line: `${"  ".repeat(depth)}- ${linkToPage(page)}` });
    for (const inside of held.get(page.id) ?? []) add(inside, depth + 1);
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
      text: parent ? "There are no Pages inside that one." : "This chat sees no Pages yet.",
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
