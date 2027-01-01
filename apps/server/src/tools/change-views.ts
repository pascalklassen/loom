// The Views in Claude's Change a Database: made, named, put in order, set up and
// deleted, by the names of the Views and of the Properties. What a View is set to is
// given whole, but for its columns' widths.

import type { LoomToolInput } from "@loom/contract";
import { asLine, newView, viewNamed, viewNameTrouble, viewsOf } from "@loom/databases";
import { ToolRefusal } from "../agents/agent-tool.ts";
import { addViewTo, changeViewOf, removeViewOf } from "../databases/databases.ts";
import { asContent } from "./content.ts";
import type { MayChange } from "./known-setup.ts";
import type { SessionTools } from "./session-tools.ts";
import type { Told } from "./told.ts";
import { seenByView } from "./view-seen.ts";
import { settingsGiven } from "./view-settings.ts";

type AskedOfView = NonNullable<LoomToolInput<"change_database">["views"]>[number];

/** Does what is asked of one View. */
export function changeView(
  told: Told,
  asked: AskedOfView,
  mayChange: MayChange,
  { databases, sight }: Pick<SessionTools, "databases" | "sight">,
): void {
  const { pages, databaseId } = told;
  const setup = () => databases.gives(databaseId, pages.setup(databaseId));
  const idOf = (name: string): string => {
    const found = viewNamed(name, setup());
    if (found) return found.id;
    const names = viewsOf(setup()).map((view) => `- ${view.name}`);
    throw new ToolRefusal(
      `This Database has no such View. It has these:\n${asContent(names.join("\n"))}`,
    );
  };
  const seen = seenByView({ databases, sight }, databaseId);
  const before = asked.before == null ? asked.before : idOf(asked.before);
  const name = asked.name === undefined ? undefined : asLine(asked.name);
  const refuseTaken = (own?: string) => {
    if (name !== undefined && viewNameTrouble(name, setup(), own) !== null) {
      throw new ToolRefusal("This Database has a View of that name already.");
    }
  };

  if (asked.view === undefined) {
    if (!name) throw new ToolRefusal("A new View needs a `name`.");
    if (asked.delete) throw new ToolRefusal("Say which `view` to delete.");
    refuseTaken();
    const settings = settingsGiven(asked, {
      setup: setup(),
      was: newView({ name, shown: [] }, 0, ""),
      seen,
    });
    told.run(() => {
      const { id } = addViewTo(pages, databaseId, { ...settings, name });
      if (before) changeViewOf(pages, databaseId, id, { before });
    });
    return;
  }

  const id = idOf(asked.view);
  const view = told.view(id)!;
  mayChange("views", id);
  if (asked.delete) return told.run(() => removeViewOf(pages, databaseId, id));
  if (name === "") throw new ToolRefusal("A View needs a name.");
  refuseTaken(id);
  const settings = settingsGiven(asked, { setup: setup(), was: view, seen });
  told.run(() => changeViewOf(pages, databaseId, id, { ...settings, name, before }));
}
