// Claude's Find: looks for Pages by their words, as Search does, or lists them as
// they stand in the tree.

import {
  pagesByHolder,
  pagesUnder,
  pageTitle,
  resultsAtOnce,
  type Page,
  type ToolPage,
} from "@loom/contract";
import { loomTool, type AgentTool, type ToolAnswer } from "../agents/agent-tool.ts";
import type { Search } from "../search/search.ts";
import { asContent, linkTo } from "./content.ts";
import type { Places } from "./place.ts";
import type { Sight } from "./sight.ts";

/** How many lines a list of Pages has at once. */
const listedAtOnce = 100;

export function findTool(sight: Sight, search: Search, places: () => Places): AgentTool {
  return loomTool("find", {
    description:
      "Finds Pages: what the person keeps in Loom, such as notes, specs and decisions. With `words` it searches titles and text, the best match first: parts of words match, and every word has to be there, so try fewer or other words when nothing comes. Without `words` it lists the Pages as they are arranged. With `in` it looks only inside that one Page. Read a Page for all of its text.",
    readOnly: true,
    run: ({ words = "", in: inside, after = 0 }) => {
      const seen = sight.pages();
      const parent = inside === undefined ? null : sight.page(inside);
      const pages = parent ? pagesUnder(seen, parent.id) : seen;
      return words.trim() === ""
        ? listed({ seen, pages, parent, after }, places())
        : found({ seen, linked: sight.linked(), pages, parent, after }, words, search, places());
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
}

const toolPage = (page: Page): ToolPage => ({ id: page.id, title: pageTitle(page) });
const count = (pages: number) => (pages === 1 ? "1 Page" : `${pages} Pages`);

function found(
  {
    seen,
    linked,
    pages,
    parent,
    after,
  }: LookedThrough & {
    /** Those whose titles it may know from a link. */
    linked: ReadonlyMap<string, Page>;
  },
  words: string,
  search: Search,
  places: Places,
): ToolAnswer {
  const results = search.findPages(words, pages, linked);
  if (results.length === 0) {
    const where = parent ? "inside that Page" : "of those this chat sees";
    return { text: `No Page ${where} has all of these words.`, pages: [] };
  }
  const shown = results.slice(after, after + resultsAtOnce);
  const lines = shown.map(({ page, passage }) => {
    const line = `- ${linkTo(page)}, in ${places.of(page, seen)}`;
    const around = passage();
    return around === null ? line : `${line}\n  ${around}`;
  });
  return answer(`${count(results.length)}, the best match first.`, lines, {
    pages: shown.map(({ page }) => page),
    left: results.length - after - shown.length,
    next: after + shown.length,
  });
}

/** The Pages as the tree has them: by what holds them, each with those inside it under it. */
function listed({ pages, parent, after }: LookedThrough, places: Places): ToolAnswer {
  const held = pagesByHolder(pages);
  const ids = new Set(pages.map(({ id }) => id));
  const lines: { page: Page; line: string }[] = [];
  const add = (page: Page, depth: number) => {
    lines.push({ page, line: `${"  ".repeat(depth)}- ${linkTo(page)}` });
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
      pages: [],
    };
  }
  const shown = lines.slice(after, after + listedAtOnce);
  return answer(
    `${count(lines.length)}, as they are arranged.`,
    shown.map(({ line }) => line),
    {
      pages: shown.map(({ page }) => page),
      left: lines.length - after - shown.length,
      next: after + shown.length,
    },
  );
}

function answer(
  head: string,
  lines: readonly string[],
  { pages, left, next }: { pages: readonly Page[]; left: number; next: number },
): ToolAnswer {
  const text = [head];
  if (lines.length > 0) text.push(asContent(lines.join("\n")));
  if (left > 0) text.push(`${left} more: call find again with after: ${next}.`);
  return { text: text.join("\n"), pages: pages.map(toolPage) };
}
