import { customBlocksIn } from "@loom/pages";
import type { Page, TrashEntry } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { body, phone } from "../../.storybook/database-story.ts";
import {
  serverOf,
  textOf,
  writingOn,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { blockCodeQuery, drawsViewsQuery } from "../blocks/block-query.ts";
import { faulty, habits } from "../blocks/block-samples.ts";
import { idOf } from "../databases/database-samples.ts";
import { trashQuery } from "../trash/trash-query.ts";
import { docOf, line, pageIds, samplePage } from "./page-samples.ts";
import { pagesQuery } from "./pages-query.ts";

// A Custom block among the words of a Page. What is in its frame nothing here can look into:
// its height says that it drew.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const plan = samplePage(pageIds.plan, "Good weeks", 50);
const week = samplePage(idOf("ba", 9400), "Habits this week", 10, { block: true });
const block = { type: "customBlock", attrs: { block: week.id } };
const before = line("Every evening I tick off what I did.");
const after = line("Three in a row, and I bake a cake.");
const among = docOf(before, block, after);

function weeks(
  doc: ReturnType<typeof docOf>,
  {
    code = habits,
    pages = [week],
    trash = [],
  }: { code?: string; pages?: Page[]; trash?: TrashEntry[] } = {},
) {
  const story = writingOn(plan, doc);
  return {
    ...story,
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      const undo = story.beforeEach({ loaded });
      const queryClient = loaded.queryClient as QueryClient;
      queryClient.setQueryData(pagesQuery.queryKey, [plan, ...pages]);
      queryClient.setQueryData(blockCodeQuery(week).queryKey, code);
      queryClient.setQueryData(drawsViewsQuery(week.id).queryKey, []);
      queryClient.setQueryData(trashQuery.queryKey, trash);
      return () => {
        queryClient.setQueryData(trashQuery.queryKey, []);
        undo?.();
      };
    },
  };
}

const blocksNow = (loaded: Loaded) => customBlocksIn(serverOf(loaded, plan.id).doc);
const drew = (canvas: Canvas) =>
  waitFor(
    () => {
      const frame = canvas
        .getAllByTitle("Habits this week")
        .find(({ tagName }: HTMLElement) => tagName === "IFRAME");
      expect(frame?.clientHeight).toBeGreaterThan(100);
    },
    { timeout: 5000 },
  );

/** The line over it has its name, which leads to its own Page. */
export const InAPage = meta.story({
  ...weeks(among),
  play: async ({ canvas }) => {
    await drew(canvas);
    const text = within(await textOf(canvas));
    await expect(text.getByRole("link", { name: "Habits this week" })).toBeVisible();
  },
});

export const OnAPhone = meta.story({
  ...weeks(among),
  globals: phone,
  play: async ({ canvas }) => drew(canvas),
});

const openMore = async (canvas: Canvas) => {
  await drew(canvas);
  await userEvent.click(
    canvas.getByRole("button", { name: "More for the Custom block Habits this week" }),
  );
};
export const ItsMenu = meta.story({
  ...weeks(among),
  play: async ({ canvas }) => {
    await openMore(canvas);
    await expect(
      await body().findByRole("menuitem", { name: "Open “Habits this week”" }),
    ).toBeVisible();
  },
});

export const Removed = meta.story({
  ...weeks(among),
  play: async ({ canvas, loaded }) => {
    await openMore(canvas);
    await userEvent.click(await body().findByRole("menuitem", { name: "Remove from this Page" }));
    await waitFor(() => expect(blocksNow(loaded as Loaded)).toEqual([]));
  },
});

const empty = docOf(before, line(""));
const pickOne = async (canvas: Canvas, typed = "/custom", name = "Custom block") => {
  const text = await textOf(canvas);
  text.focus();
  document.getSelection()!.collapse(text.lastElementChild, 0);
  await userEvent.keyboard(typed);
  await userEvent.click(await body().findByRole("option", { name }));
};
/** "/" lists those of the Project. */
export const PickingOne = meta.story({
  ...weeks(empty),
  play: async ({ canvas }) => {
    await pickOne(canvas);
    await expect(await body().findByRole("option", { name: "Habits this week" })).toBeVisible();
  },
});

export const Picked = meta.story({
  ...weeks(empty),
  play: async ({ canvas, loaded }) => {
    await pickOne(canvas);
    await userEvent.click(await body().findByRole("option", { name: "Habits this week" }));
    await drew(canvas);
    await waitFor(() => expect(blocksNow(loaded as Loaded)).toEqual([{ block: week.id }]));
  },
});

export const NoneToPick = meta.story({
  ...weeks(empty, { pages: [] }),
  play: async ({ canvas }) => {
    await pickOne(canvas);
    await expect(await body().findByText(/^This Project has no Custom block yet/)).toBeVisible();
  },
});

export const NoneToPickInGerman = meta.story({
  ...weeks(empty, { pages: [] }),
  globals: { language: "de-DE" },
  play: async ({ canvas }) => {
    await pickOne(canvas, "/eigen", "Eigener Block");
    await expect(await body().findByText(/^Dieses Projekt hat noch keinen/)).toBeVisible();
  },
});

export const WithAFault = meta.story({
  ...weeks(among, { code: faulty }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/^Something in this block failed/)).toBeVisible();
  },
});

export const Deleted = meta.story({
  ...weeks(among, {
    pages: [],
    trash: [{ kind: "page", id: week.id, at: Date.now(), by: { kind: "person" }, pages: [week] }],
  }),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("This Custom block, “Habits this week”, was deleted."),
    ).toBeVisible();
    await expect(
      within(await textOf(canvas)).getByRole("button", { name: "Restore" }),
    ).toBeVisible();
  },
});
