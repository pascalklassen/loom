// The Templates that come with Loom. They are no Pages: what one makes is worked out here,
// so nobody can edit one, it is in no Project, and it can be used in any. A later Loom may
// change what they say. What was made from one is a Database like any other, and knows
// nothing of it any more.

import type { DatabaseSetup, LoomTemplate, Option, Property } from "@loom/contract";
import { asLine } from "./conditions.ts";
import { sameName } from "@loom/formula";
import { newSetup, type NewProperty } from "./properties.ts";
import { newView } from "./views.ts";

interface FromLoom {
  /** What it is called, and the Database it makes too. */
  name: string;
  icon: string;
  /** What one gets, in a few words. */
  about: string;
  setup: (newId: () => string) => DatabaseSetup;
}

interface MadeFromLoom {
  title: string;
  icon: string;
  setup: DatabaseSetup;
  /** Of the one for daily notes: the Date that says which day each is for. */
  dayProperty?: string;
}

/** In the order they are offered. */
export const loomTemplates: Readonly<Record<LoomTemplate, FromLoom>> = {
  tasks: {
    name: "Tasks",
    icon: "📋",
    about: "A board, and a list by due date",
    setup: (newId) =>
      withViews(
        newId,
        [
          { name: "Status", type: "status" },
          { name: "Due", type: "date" },
        ],
        ([status, due]) => [
          { name: "Board", layout: "board", by: status!.id, shown: [status!.id, due!.id] },
          {
            name: "By due date",
            // Whatever the person calls their statuses, and however many there are.
            filters: [{ property: status!.id, test: "not", value: "done" }],
            sorts: [{ property: due!.id, down: false }],
            shown: [status!.id, due!.id],
          },
        ],
        { dueDate: "Due" },
      ),
  },
  "daily-notes": {
    name: "Daily notes",
    icon: "🌤️",
    about: "One Page a day",
    setup: (newId) =>
      withViews(newId, [{ name: "Day", type: "date" }], ([day]) => [
        {
          name: "Newest first",
          sorts: [{ property: day!.id, down: true }],
          shown: [day!.id],
        },
      ]),
  },
  "reading-list": {
    name: "Reading list",
    icon: "📖",
    about: "Books, with room for notes",
    setup: (newId) =>
      withViews(
        newId,
        [
          // No Status: every unread book would be an open Task.
          { name: "Shelf", type: "choice", options: values(["To read", "Reading", "Read"], newId) },
          { name: "Author", type: "text" },
          { name: "Finished", type: "date" },
        ],
        ([shelf, author, finished]) => [
          { name: "Shelves", layout: "board", by: shelf!.id, shown: [shelf!.id, author!.id] },
          { name: "Every book", shown: [shelf!.id, author!.id, finished!.id] },
        ],
      ),
  },
};

type NewView = Parameters<typeof newView>[0];

function withViews(
  newId: () => string,
  asked: readonly NewProperty[],
  views: (properties: readonly Property[]) => readonly NewView[],
  more: Parameters<typeof newSetup>[2] = {},
): DatabaseSetup {
  const setup = newSetup(asked, newId, more);
  return {
    ...setup,
    views: views(setup.properties).map((each, position) => newView(each, position, newId())),
  };
}

const values = (names: readonly string[], newId: () => string): Option[] =>
  names.map((name, position) => ({ id: newId(), position, name, deleted: false }));

/** The Database one makes, with ids of its own. */
export function fromLooms(template: LoomTemplate, newId: () => string): MadeFromLoom {
  const { name, icon, setup: setUp } = loomTemplates[template];
  const setup = setUp(newId);
  return {
    title: name,
    icon,
    setup,
    ...(template === "daily-notes" ? { dayProperty: setup.properties[0]!.id } : {}),
  };
}

/** Which one goes by this name; undefined for any other. */
export const loomTemplateNamed = (name: string): LoomTemplate | undefined =>
  (Object.keys(loomTemplates) as LoomTemplate[]).find((each) =>
    sameName(loomTemplates[each].name, asLine(name)),
  );
