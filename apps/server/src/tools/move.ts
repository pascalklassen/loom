// Claude's Move: Pages to another place, each with everything inside it.

import {
  pageHolder,
  pagesAtOnce,
  type LoomToolInput,
  type Page,
  type PageTarget,
} from "@loom/contract";
import { loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import { asContent, linkToPage } from "./content.ts";
import type { Sight } from "./sight.ts";
import { answered, inOneGo, named, part, type Done, type SessionTools } from "./session-tools.ts";

export function moveTool(tools: SessionTools): AgentTool {
  const { sight, places } = tools;
  return loomTool("move", {
    description: `Moves Pages, each with everything inside it, up to ${pagesAtOnce} in one call: all of them or none. Those you move into the same place stand there in the order you give. Links to them keep working. A row that goes into another Database takes the values of each Property that has the same name and type there; you are told which it leaves. It doesn't ask the person first.`,
    readOnly: false,
    run: ({ moves }) => {
      /** The last Page this call put in each place, which the next one goes after. */
      const last = new Map<string, string>();
      const done = inOneGo(tools, (pages) =>
        moves.map((asked, index): Done => {
          const page = part(`Page ${index + 1} of these`, () => sight.pageToChange(asked.page));
          return part(named(page), () => {
            const from = places().of(page, sight.pages());
            const left = pages.move(page.id, targetOf(sight, asked, page, last));
            const seen = sight.pages();
            const moved = seen.find(({ id }) => id === page.id) ?? page;
            return {
              page: moved,
              change: {
                type: "moved",
                from,
                to: places().of(moved, seen),
                ...(left.length > 0 ? { left } : {}),
              },
            };
          });
        }),
      );
      const answer = answered("Moved.", done, sight.pages());
      const stay = done.flatMap(({ page, change }) =>
        change.type === "moved" && change.left
          ? [`- ${linkToPage(page)}: ${change.left.join(", ")}`]
          : [],
      );
      if (stay.length === 0) return answer;
      return {
        ...answer,
        text: `${answer.text}\nWhere they are now there is no place for these values. Loom keeps them for when the row comes back:\n${asContent(stay.join("\n"))}`,
      };
    },
  });
}

function targetOf(
  sight: Sight,
  { in: inside, before, after }: LoomToolInput<"move">["moves"][number],
  page: Page,
  last: Map<string, string>,
): PageTarget {
  if ([inside, before, after].filter((each) => each !== undefined).length !== 1) {
    throw new ToolRefusal("Say where it goes with one of `in`, `before` and `after`.");
  }
  const beside = before ?? after;
  if (beside !== undefined) {
    const { id } = sight.pageToStandBeside(beside);
    return { beside: id, edge: before === undefined ? "after" : "before" };
  }
  const place = sight.place(inside);
  const previous = last.get(pageHolder(place));
  last.set(pageHolder(place), page.id);
  return previous === undefined || previous === page.id
    ? { in: place }
    : { beside: previous, edge: "after" };
}
