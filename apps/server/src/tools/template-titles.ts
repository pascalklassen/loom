// What a Template's title takes from each new row, as an agent is told it: whoever writes
// braces has to know at once which of them mean nothing.

import { isTemplate, type Page } from "@loom/contract";
import { blanksIn, fillsIn } from "@loom/databases";
import { titleHome } from "../pages/filled-titles.ts";
import { messageTold } from "./formula-lines.ts";
import type { SessionTools } from "./session-tools.ts";

/** How one is written, for the tools that make and change a Template. */
export const howTitles = `In the title of a Database's Template braces stand for what each new row fills in as it is made: the name of a Property, “Rent {Month}”, or any line a Formula can be, “Rent {TEXT([Due],"mmmm yyyy")}”. Rows that the Template makes by itself, and that are still to come, follow the title too.`;

/** In a sentence or two; undefined for a title that is the same for every row. */
export function titleTold(
  { databases, sight }: Pick<SessionTools, "databases" | "sight">,
  { title, parentId, ...page }: Page,
): string | undefined {
  if (!isTemplate(page) || parentId === null || !title.includes("{")) return undefined;
  const all = databases.everyOne(sight.seeing(), parentId);
  const home = titleHome(all, parentId);
  const blanks = home ? blanksIn(title, home) : [];
  if (blanks.length === 0) return undefined;
  const taken = blanks.filter(fillsIn).map(({ written }) => written);
  const lost = blanks.flatMap(({ written, trouble, problem }) => {
    if (trouble === undefined) return [];
    const why = problem ? messageTold(problem, home!.formulas, all) : trouble;
    return `${written} stays as it is written: ${why}`;
  });
  return [
    ...(taken.length > 0 ? [`Its title takes ${taken.join(" and ")} from each new row.`] : []),
    ...lost,
  ].join(" ");
}
