// Claude's Read of a Page with `look`: not what it says, but how it looks to the person. What a
// picture shows is no more than the Session may read: a Database it doesn't see all of, and a
// Custom block that draws one, are only said to be there.

import { pageAddressOf, pageTitle, rowsIn, type DrawnView, type Page } from "@loom/contract";
import { propertiesOf } from "@loom/databases";
import { ToolRefusal, type ToolAnswer } from "../agents/agent-tool.ts";
import type { SessionTools } from "./session-tools.ts";
import { goesByUnseen } from "./sight.ts";

const viewInWords: Record<DrawnView, string> = {
  light: "in light",
  dark: "in dark",
  narrow: "as on a phone",
};

type Tools = Pick<SessionTools, "sight" | "databases" | "pictures">;

/** What an agent does once it changed how a Page looks, where it can. */
export const lookFirst = ({ pictures }: Pick<SessionTools, "pictures">): string =>
  pictures
    ? " Before you say that it is done, look at it: read it with `look`, and put right what doesn't look good."
    : "";

export async function lookAtPage(page: Page, tools: Tools, part: number): Promise<ToolAnswer> {
  if (!tools.pictures) {
    throw new ToolRefusal(
      "Pictures of a Page can only be taken where Loom runs as the desktop app, and never of a copy. Tell the person that you haven't seen how it looks.",
    );
  }
  const mayDraw = seenWhole(tools);
  if (page.database && !mayDraw.has(page.id)) {
    throw new ToolRefusal(
      "This chat doesn't see all that this Database shows, so it gets no pictures of it.",
    );
  }
  const drawn = await tools.pictures.page(page.id, { mayDraw: [...mayDraw], part });
  if (!drawn) throw new ToolRefusal("There was no picture of it in time. Try it once more.");
  const { pictures, parts } = drawn;
  if (pictures.length === 0) {
    throw new ToolRefusal(parts === 1 ? "It has only one part." : `It has only ${parts} parts.`);
  }
  const views = pictures.map(({ view }) => viewInWords[view]).join("; ");
  const more = parts > 1 ? ` Part ${part} of ${parts}, from its top.` : "";
  return {
    text: `How ${pageAddressOf(page.id)} looks to the person: ${views}.${more} Of tabs all show here, each other one under its name; the person sees one at a time. Sections that fold are open here, and start shut for the person.`,
    images: pictures.map(({ data }) => ({ mediaType: "image/png", data })),
    pages: [{ id: page.id, title: pageTitle(page) }],
  };
}

/** The Databases of which the Session sees every row and all that they show, and the Custom blocks that draw no others. */
function seenWhole({ sight, databases }: Tools): Set<string> {
  const seen = sight.pages();
  const sees = sight.seeing();
  const own = new Set(sight.changeable().map(({ id }) => id));
  const isWhole = (database: Page): boolean => {
    const held = databases.valuesOfRows(database.id);
    const worked = databases.workedOut(database.id, { sees, held });
    const rows = rowsIn(seen, database);
    return (
      worked !== null &&
      !propertiesOf(worked.setup).some(({ id }) => goesByUnseen(worked, id, rows, { kept: true }))
    );
  };
  const whole = new Set(
    seen.flatMap((page) => (page.database && own.has(page.id) && isWhole(page) ? page.id : [])),
  );
  const blocks = seen.filter(
    ({ id, block }) =>
      block && databases.viewsDrawnBy(id).every(({ databaseId }) => whole.has(databaseId)),
  );
  return new Set([...whole, ...blocks.map(({ id }) => id)]);
}
