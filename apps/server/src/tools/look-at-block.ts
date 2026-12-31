// Claude's Read of a Custom block with `look`: not its code, but what that draws.

import type { BlockRows } from "@loom/blocks";
import {
  deletedName,
  pageAddressOf,
  pageTitle,
  rowsIn,
  type BlockView,
  type Page,
} from "@loom/contract";
import { blockRows, colourIn, conditionsOf, rowsOf, sortsOf } from "@loom/databases";
import { ToolRefusal, type ToolAnswer } from "../agents/agent-tool.ts";
import { asContent, linkToPage } from "./content.ts";
import type { SessionTools } from "./session-tools.ts";
import { goesByUnseen } from "./sight.ts";

const viewInWords: Record<BlockView, string> = {
  light: "in light, 900 pixels wide",
  dark: "in dark, 900 pixels wide",
  narrow: "as narrow as on a phone, 390 pixels wide",
};

export async function lookAtBlock(
  page: Page,
  tools: Pick<SessionTools, "sight" | "databases" | "today" | "drawBlock">,
): Promise<ToolAnswer> {
  if (!page.block) throw new ToolRefusal("`look` is for a Custom block, and that Page is none.");
  const { drawBlock } = tools;
  if (!drawBlock) {
    throw new ToolRefusal(
      "Pictures of a Custom block can only be taken where Loom runs as the desktop app, and never on a copy. Tell the person that you haven't seen it.",
    );
  }
  const drew = rowsFor(page, tools);
  const drawn = await drawBlock(page.id, drew.rows);
  if (!drawn) {
    throw new ToolRefusal(
      "It gave no picture in time. Its code may go on without end; look for a loop that never stops.",
    );
  }
  const { pictures, troubles } = drawn;
  const shown =
    pictures.length === 0
      ? "It draws nothing."
      : `What it draws: ${pictures.map(({ view }) => viewInWords[view]).join("; ")}.`;
  const failed =
    troubles.length === 0
      ? "Nothing failed in its code."
      : `This failed in its code:\n${asContent(troubles.map((each) => `- ${each}`).join("\n"))}`;
  return {
    text: `The Custom block ${pageAddressOf(page.id)}. ${drew.about} ${shown}\n${failed}`,
    images: pictures.map(({ data }) => ({ mediaType: "image/png", data })),
    pages: [{ id: page.id, title: pageTitle(page) }],
  };
}

/**
 * The rows of the first View it draws, of a Database the Session sees, and no more of them
 * than read would tell it.
 */
function rowsFor(
  { id }: Page,
  { sight, databases, today }: Pick<SessionTools, "sight" | "databases" | "today">,
): { rows: BlockRows | null; about: string } {
  const seen = new Map(sight.pages().map((page) => [page.id, page]));
  const first = databases.viewsDrawnBy(id).find(({ databaseId }) => seen.has(databaseId));
  if (!first) {
    return { rows: null, about: "No View of a Database is drawn by it, so it was given no rows." };
  }
  const database = seen.get(first.databaseId)!;
  const worked = databases.workedOut(database.id, {
    sees: sight.seeing(),
    held: databases.valuesOfRows(database.id),
  })!;
  const { setup, valuesOf } = worked;
  const view = setup.views.find((each) => each.id === first.viewId)!;
  const which = `the View “${view.name}” of ${linkToPage(database)}`;
  const all = rowsIn([...seen.values()], database);
  const goesBy = [...conditionsOf(setup, view), ...sortsOf(setup, view), ...view.colours];
  if (goesBy.some(({ property }) => goesByUnseen(worked, property, all))) {
    return {
      rows: null,
      about: `It was given no rows: ${which} goes by a Formula that reads Pages this chat doesn't see.`,
    };
  }
  const linked = new Map([...sight.linked(), ...seen]);
  const colourWith = colourIn({ setup, view, today: today() });
  return {
    rows: blockRows({
      setup,
      rows: rowsOf(all, { setup, view, valuesOf, today: today() }),
      valuesOf,
      colourOf: (rowId) => colourWith(valuesOf(rowId)),
      titleOf: (pageId) => {
        const page = linked.get(pageId);
        return page ? pageTitle(page) : deletedName.page;
      },
      today: today(),
      // As the person has it, so that what they press shows too.
      mayChange: true,
      mayAdd: true,
    }),
    about: `It was given the rows of ${which}.`,
  };
}
