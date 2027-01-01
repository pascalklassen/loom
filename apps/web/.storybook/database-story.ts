// What the stories of Databases share: the app at the jobs in the garden, with the
// rows and Properties a story asks for, and the ways to its names and values.

import type { DatabaseSetup, Page, Property, Waits } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within, type UserEventObject } from "storybook/test";
import { databaseQuery } from "../src/databases/database-query.ts";
import {
  databasePage,
  eachType,
  seedDatabase,
  setupOf,
  tenRows,
  type SampleRow,
  type SampleView,
} from "../src/databases/database-samples.ts";
import { useShownRows } from "../src/databases/shown-rows.ts";
import { samplePage } from "../src/pages/page-samples.ts";
import { pagesQuery } from "../src/pages/pages-query.ts";
import { orpc } from "../src/rpc/client.ts";
import { appAt } from "./app-at.ts";
import type { Canvas, Loaded } from "./page-story.ts";
import { pressEsc } from "./press-esc.ts";
import { seedSidebar } from "./sidebar-data.ts";
import { hasMadeRoom, pointer } from "./pointer.ts";

export const phone = { viewport: { value: "phone" } };
export const body = (): Canvas => within(document.body);
/** The line of a Formula in its panel. */
export const formulaField = () => body().getByRole("textbox", { name: "Formula" });
/** Takes what is suggested there. The test's own keys miss what the browser then writes in the field. */
export async function takeSuggested(
  userEvent: Pick<UserEventObject, "keyboard">,
  keys = "{Enter}",
) {
  await userEvent.keyboard(keys);
  const line = formulaField() as HTMLTextAreaElement;
  const { value: written, selectionStart } = line;
  line.value = written;
  line.setSelectionRange(selectionStart, selectionStart);
}
/** The page that New opened, with the caret in its empty title. */
export async function newPage(canvas: Canvas): Promise<HTMLElement> {
  const place = await waitFor(
    () =>
      canvas.queryByRole("dialog", { name: "Row" }) ??
      canvas.getByRole("complementary", { name: "Row" }),
  );
  await waitFor(() => {
    const title = within(place).getByRole("textbox", { name: "Page title" });
    expect(title).toHaveFocus();
    expect(title).toHaveValue("");
  });
  return place;
}
/** Closes the row that is open. */
export async function closeOpen(canvas: Canvas): Promise<void> {
  pressEsc();
  await waitFor(() => {
    expect(canvas.queryByRole("dialog", { name: "Row" })).toBeNull();
    expect(canvas.queryByRole("complementary", { name: "Row" })).toBeNull();
  });
}
const readingList = samplePage("9a000000-0000-4000-8000-0000000000aa", "Reading list", 9000);

/** The app at the Database, or at one of its rows. */
export function gardenJobs({
  rows = tenRows,
  properties = eachType,
  at = databasePage,
  known = true,
  workspaceId = null,
  linked = false,
  others = [],
  views,
  templates = [],
  every,
  repeats,
  quickEntry,
  waits,
}: {
  rows?: SampleRow[];
  properties?: readonly Property[];
  at?: Page;
  /** Whether the server has told what is in the Database. */
  known?: boolean;
  /** Where the Database is, if in a Workspace. */
  workspaceId?: string | null;
  /** Whether another Page links to the Database. */
  linked?: boolean;
  /** Pages there are besides. */
  others?: readonly Page[];
  /** Its Views, when it has more than the one table that shows everything. */
  views?: readonly SampleView[];
  /** Its Templates. */
  templates?: readonly SampleRow[];
  /** The one that every new row starts from. */
  every?: SampleRow;
  /** Those that make rows by themselves. */
  repeats?: DatabaseSetup["repeats"];
  /** What Quick note asks for, once that was picked. */
  quickEntry?: string[];
  /** How its rows wait for each other. */
  waits?: Waits;
} = {}) {
  return {
    ...appAt(`/pages/${at.id}`),
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      const queryClient = loaded.queryClient as QueryClient;
      const undo = seedSidebar(queryClient);
      // As in a window that was just opened, whatever the story before did.
      useShownRows.setState({ most: {}, aside: {}, column: {}, day: {} });
      queryClient.setQueryData(pagesQuery.queryKey, [
        { ...readingList, linksTo: linked ? [databasePage.id] : [] },
        ...others,
        ...[
          at.id === databasePage.id ? at : databasePage,
          ...[...templates, ...rows].map(({ page }) => page),
        ].map((page) => ({
          ...page,
          workspaceId,
        })),
      ]);
      if (known) {
        const setup = {
          ...setupOf(properties, views),
          ...(every ? { everyTemplate: every.page.id } : {}),
          ...(repeats ? { repeats } : {}),
          ...(quickEntry ? { quickEntry } : {}),
          ...(waits ? { waits } : {}),
        };
        seedDatabase(queryClient, databasePage.id, setup, [...templates, ...rows]);
        for (const { page } of rows) {
          queryClient.setQueryData(
            orpc.database.madeBy.queryKey({ input: { pageId: page.id } }),
            () => null,
          );
        }
      }
      return undo;
    },
  };
}

export const known = (loaded: Loaded, id = databasePage.id) =>
  (loaded.queryClient as QueryClient).getQueryData(databaseQuery(id).queryKey)!;
export const valueOf = (loaded: Loaded, row: SampleRow, property: Property) =>
  known(loaded).rows.find(({ page }) => page === row.page.id)?.values[property.id];
/**
 * From now on the server refuses each change of a row's values and of its place: at once, or
 * where it `waits` as soon as the answer is called.
 */
export function movesRefused(loaded: Loaded, { waits = false } = {}): () => void {
  const { promise: asked, resolve: refuse } = Promise.withResolvers<void>();
  if (!waits) refuse();
  for (const call of [orpc.database.setValues, orpc.page.move]) {
    (loaded.queryClient as QueryClient).setMutationDefaults(call.mutationKey(), {
      mutationFn: async () => {
        await asked;
        throw new Error("There's no such row anymore.");
      },
    });
  }
  return refuse;
}
export const table = (canvas: Canvas) => canvas.findByRole("table");
export const names = (canvas: Canvas) => canvas.findByRole("group", { name: "Properties" });
export const nameIn = async (canvas: Canvas, name: string) =>
  within(await names(canvas)).getByRole("button", { name });
export const value = (canvas: Canvas, label: string) =>
  canvas.findByRole("button", { name: new RegExp(`^${label}: `) });
export const rowTitles = (canvas: Canvas) => canvas.getAllByRole("rowheader").map(titleIn);
/** What a title's cell says, without "Open", which only shows under the pointer. */
export function titleIn(cell: HTMLElement): string {
  const copy = cell.cloneNode(true) as HTMLElement;
  copy.querySelector("[data-open-row]")?.remove();
  return copy.textContent;
}
/** Opens a row of a table by "Open" in its title's cell, which shows under the pointer. */
export async function openFromTable(
  canvas: Canvas,
  userEvent: Pick<UserEventObject, "click">,
  title: string,
) {
  // The test's own pointer has no `:hover`.
  const link = await canvas.findByRole("link", { name: title });
  await userEvent.click(link.closest("th")!.querySelector("[data-open-row]")!);
}
/** Opens the panel of a column's Property, by "Edit" in the menu of its name. */
export async function editColumn(
  canvas: Canvas,
  userEvent: Pick<UserEventObject, "click">,
  name: string,
  /** What the panel is called. */
  title: "Property" | "Formula" = "Property",
): Promise<Canvas> {
  await userEvent.click(await nameIn(canvas, name));
  await userEvent.click(await body().findByRole("menuitem", { name: "Edit" }));
  return within(await body().findByRole("dialog", { name: title }));
}
/** Drags an element over another, to `x` and `y` within that one; "drop" lets it go there. */
export function dragging(
  from: Element,
  onto: Element,
  { x = 4, y = 4 }: { x?: number; y?: number },
) {
  // The mouse picks the cells of a table: a row is held by its title.
  const held = from.matches("tr") ? from.querySelector("th")! : from;
  const { left, top } = onto.getBoundingClientRect();
  const at = { clientX: left + x, clientY: top + y };
  return {
    over: async () => {
      const box = held.getBoundingClientRect();
      const start = { clientX: box.left + 4, clientY: box.top + 4 };
      pointer("pointerdown", held, start);
      pointer("pointermove", held, { ...start, clientY: start.clientY + 8 });
      // What is dragged shows before anything can be under it.
      await waitFor(() => expect(from.closest(".opacity-50")).toBeInTheDocument());
      pointer("pointermove", onto, at);
    },
    drop: () => pointer("pointerup", onto, at),
  };
}
export { hasMadeRoom, pointer };
