// The Trash for the stories, beside the Project Garden with a few Pages.

import type { Page, Project, TrashEntry } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { garden, gardenFirst, seedSidebar } from "./sidebar-data.ts";
import { sampleSessions } from "../src/chats/chat-samples.ts";
import { sessionsQuery } from "../src/chats/sessions-query.ts";
import {
  databasePage,
  seedDatabase,
  setupOf,
  takes,
  tenThatTake,
  jobs,
} from "../src/databases/database-samples.ts";
import { samplePage } from "../src/pages/page-samples.ts";
import { pagesQuery } from "../src/pages/pages-query.ts";
import { projectsQuery } from "../src/projects/projects-query.ts";
import { trashQuery } from "../src/trash/trash-query.ts";

const id = (last: number) => `9c000000-0000-4000-8000-0000000000${String(last).padStart(2, "0")}`;
const inGarden = { projectId: "garden" };
const person = { kind: "person" } as const;
/** By the wall clock, as the rows say it. */
const on = (day: number, hour: number, minute: number) =>
  new Date(2026, 11, day, hour, minute).getTime();

export const beds = samplePage(id(1), "Beds", 30, { ...inGarden, icon: "🌱" });
const fence = samplePage(id(2), "Along the fence", 29, { ...inGarden, parentId: beds.id });
export const tools = samplePage(id(3), "Tools to buy", 40, { ...inGarden, icon: "🧰" });
export const gardenPages: Page[] = [beds, fence, tools];

/** A Page alone, whose place is still there. */
export const beansGone: TrashEntry = {
  kind: "page",
  id: id(4),
  at: on(15, 9, 30),
  by: person,
  pages: [samplePage(id(4), "Beans", 28, { ...inGarden, parentId: fence.id, icon: "🫘" })],
};

export const greenhouse = samplePage(id(5), "Greenhouse", 60, { ...inGarden, icon: "🏡" });
export const shelves = samplePage(id(6), "Shelves", 61, { ...inGarden, parentId: greenhouse.id });
/** A Page with five in it, which Claude deleted. */
export const greenhouseGone: TrashEntry = {
  kind: "page",
  id: greenhouse.id,
  at: on(14, 16, 5),
  by: { kind: "session", sessionId: sampleSessions[1]!.id },
  pages: [
    greenhouse,
    shelves,
    ...["Glass", "Heating", "Seedlings", "What it cost"].map((title, index) =>
      samplePage(id(7 + index), title, 62 + index, { ...inGarden, parentId: greenhouse.id }),
    ),
  ],
};

const seeds = samplePage(id(14), "Seeds", 70, { ...inGarden, database: true });
const seed = (last: number, title: string) =>
  samplePage(id(last), title, 70 + last, { ...inGarden, parentId: seeds.id });
/** A Database with two rows. */
export const seedsGone: TrashEntry = {
  kind: "page",
  id: seeds.id,
  at: on(14, 12, 0),
  by: person,
  pages: [seeds, seed(15, "Carrots"), seed(16, "Leeks")],
};
/** One more of its rows, deleted before it. */
export const peasGone: TrashEntry = {
  kind: "page",
  id: id(17),
  at: on(13, 12, 0),
  by: person,
  pages: [seed(17, "Peas")],
};

export const kitchen: Project = {
  ...garden,
  id: "kitchen",
  name: "Kitchen",
  path: "D:\\kitchen-planner",
  baseBranch: "main",
};
const inKitchen = { projectId: kitchen.id };
export const plan = samplePage(id(11), "The plan", 80, inKitchen);
/** A Project with its Pages and a chat. */
export const kitchenGone: TrashEntry = {
  kind: "project",
  id: kitchen.id,
  at: on(12, 18, 40),
  by: person,
  project: kitchen,
  pages: [plan, samplePage(id(12), "Who to ask", 81, inKitchen)],
};
/** A Page deleted from it before. */
export const coloursGone: TrashEntry = {
  kind: "page",
  id: id(13),
  at: on(10, 11, 0),
  by: person,
  pages: [samplePage(id(13), "Colours for the walls", 90, { ...inKitchen, icon: "🎨" })],
};
export const kitchenChat = {
  ...sampleSessions[1]!,
  id: "5e000000-0000-4000-8000-0000000000d1",
  projectId: kitchen.id,
  title: "Which tiles fit?",
};

export const everything = [beansGone, greenhouseGone, kitchenGone, coloursGone];

/** A Property deleted from a Database, which is still there. */
export const takesGone: TrashEntry = {
  kind: "property",
  id: takes.id,
  at: on(15, 11, 20),
  by: person,
  pages: [],
  databaseId: databasePage.id,
  property: { name: takes.name, type: takes.type },
  values: 9,
};
/** Rows of a file that an Undo took back, one of them with a Page inside. */
export const importGone: TrashEntry = {
  kind: "rows",
  id: id(20),
  at: on(15, 12, 10),
  by: person,
  databaseId: databasePage.id,
  rows: 48,
  pages: Array.from({ length: 49 }, (_, index) =>
    samplePage(id(100 + index), `Bought ${index + 1}`, 100 + index, {
      ...inGarden,
      parentId: index === 48 ? id(100) : databasePage.id,
    }),
  ),
};
/** For `seeded`: the same Trash, with the Database that these are of. */
export function seedTrashWithAProperty(queryClient: QueryClient) {
  const undo = seedTrash([importGone, takesGone, beansGone])(queryClient);
  const rows = tenThatTake.map(({ page }) => ({ ...page, projectId: garden.id }));
  queryClient.setQueryData(pagesQuery.queryKey, [
    ...gardenPages,
    { ...databasePage, projectId: garden.id },
    ...rows,
  ]);
  seedDatabase(queryClient, databasePage.id, setupOf([jobs.who]), tenThatTake);
  return undo;
}

/** For `seeded`: the Projects with Garden, its Pages, and this in the Trash. */
export function seedTrash(trash: TrashEntry[]) {
  return (queryClient: QueryClient) => {
    const undo = seedSidebar(queryClient);
    queryClient.setQueryData(projectsQuery.queryKey, gardenFirst);
    queryClient.setQueryData(pagesQuery.queryKey, gardenPages);
    queryClient.setQueryData(sessionsQuery.queryKey, (sessions) => [
      ...(sessions ?? []),
      kitchenChat,
    ]);
    queryClient.setQueryData(trashQuery.queryKey, trash);
    return undo;
  };
}
