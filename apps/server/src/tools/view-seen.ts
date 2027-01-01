// What a View may go by, as far as one Session sees it (docs/adr/0007-agents-see-one-project.md).

import { rowsIn, type Property } from "@loom/contract";
import { ToolRefusal } from "../agents/agent-tool.ts";
import { asContent } from "./content.ts";
import type { SessionTools } from "./session-tools.ts";
import { goesByUnseen } from "./sight.ts";

type Tools = Pick<SessionTools, "databases" | "sight">;

export interface SeenByView {
  databaseId: string;
  /** Refuses to go by what a Formula of this Database gives where some of that isn't told. */
  refuseUnseen: (property: Property) => void;
  /** The id of the Custom block at an address. */
  blockAt: (address: string) => string;
}

export const seenByView = (tools: Tools, databaseId: string): SeenByView => ({
  databaseId,
  refuseUnseen: refusingUnseen(tools, databaseId),
  blockAt: (address) => {
    const page = tools.sight.page(address);
    if (page.block) return page.id;
    throw new ToolRefusal(
      "`block` is the address of a Custom block, and that Page is none. create makes one, with `block`.",
    );
  },
});

const refusingUnseen =
  ({ databases, sight }: Tools, databaseId: string) =>
  ({ id, type, name }: Property): void => {
    if (type !== "formula") return;
    const worked = databases.workedOut(databaseId, {
      sees: sight.seeing(),
      held: databases.valuesOfRows(databaseId),
    })!;
    const rows = rowsIn(sight.pages(), { id: databaseId });
    if (!goesByUnseen(worked, id, rows, { kept: true })) return;
    throw new ToolRefusal(
      `This Formula reads Pages this chat doesn't see, so it can't sort or filter by it, nor take days or colours from it.\n${asContent(name)}`,
    );
  };
