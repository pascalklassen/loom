import { customBlocksIn, pageFormat } from "@loom/pages";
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
import { faulty, habits, jobTiles, onFocus } from "../blocks/block-samples.ts";
import { idOf } from "../databases/database-samples.ts";
import { PageChanges } from "../chats/page-changes.tsx";
import { trashQuery } from "../trash/trash-query.ts";
import { seedHistory } from "./history-samples.ts";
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
    more,
  }: {
    code?: string | null;
    pages?: Page[];
    trash?: TrashEntry[];
    more?: (queryClient: QueryClient, loaded: Loaded) => void;
  } = {},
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
      more?.(queryClient, loaded);
      return () => {
        queryClient.setQueryData(trashQuery.queryKey, []);
        undo?.();
      };
    },
  };
}

const blocksNow = (loaded: Loaded) => customBlocksIn(serverOf(loaded, plan.id).doc);
const frameOf = (canvas: Canvas): HTMLElement | undefined =>
  canvas
    .queryAllByTitle("Habits this week")
    .find(({ tagName }: HTMLElement) => tagName === "IFRAME");
const drew = (canvas: Canvas) =>
  waitFor(() => expect(frameOf(canvas)?.clientHeight).toBeGreaterThan(100), { timeout: 5000 });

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

/** Claude writes them, so the list leads to a chat. */
export const NoneToPick = meta.story({
  ...weeks(empty, { pages: [] }),
  play: async ({ canvas }) => {
    await pickOne(canvas);
    await expect(await body().findByText(/^This Project has no Custom block yet/)).toBeVisible();
    const list = within(body().getByText(/^This Project has no/).parentElement!);
    await userEvent.click(list.getByRole("button", { name: "Ask Claude" }));
    await expect(await canvas.findByRole("complementary", { name: "Chat" })).toBeVisible();
    await expect(body().queryByText(/^This Project has no/)).toBeNull();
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

/** Esc from its line holds it: all of it is under a blue, as a View is. */
export const HeldByTheKeyboard = meta.story({
  ...weeks(among),
  play: async ({ canvas }) => {
    await drew(canvas);
    const text = await textOf(canvas);
    within(text).getByRole("link", { name: "Habits this week" }).focus();
    await userEvent.keyboard("{Escape}");
    await expect(text).toHaveFocus();
    const held = text.querySelector(".database-block")!;
    await waitFor(() =>
      expect(getComputedStyle(held, "::after").backgroundColor).toMatch(/^rgba\(35, 131, 226/),
    );
  },
});

/** Here it only shows rows, whatever its code wants. */
export const WantsToChangeRows = meta.story({
  ...weeks(among, { code: habits + onFocus }),
  play: async ({ canvas }) => {
    await drew(canvas);
    frameOf(canvas)!.focus();
    const said = await body().findByText(
      "Nothing changed: here this Custom block only shows rows.",
    );
    // It fades in.
    await waitFor(() => expect(said).toBeVisible());
  },
});

/** Its code asks for rows, and no View uses it. */
export const WithoutAView = meta.story({
  ...weeks(among, { code: jobTiles }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/^This Custom block draws the rows/)).toBeVisible();
  },
});

/** Its code can't be had from the server. */
export const NotLoaded = meta.story({
  ...weeks(among, {
    more: (queryClient) => queryClient.removeQueries({ queryKey: blockCodeQuery(week).queryKey }),
  }),
  play: async ({ canvas }) => {
    const said = await canvas.findByText(
      /^Couldn't load Habits this week: /,
      {},
      { timeout: 15_000 },
    );
    await expect(said).toBeVisible();
  },
});

/** An old Version has it at work, with the way to its Page and no "…". */
export const InAnOldVersion = meta.story({
  ...weeks(among, {
    more: (queryClient, loaded) =>
      seedHistory(queryClient, plan, serverOf(loaded, plan.id), [
        {
          at: new Date("2026-12-12T09:00"),
          content: { title: plan.title, doc: docOf(before, block) },
        },
        { at: new Date("2026-12-14T09:00"), content: { title: plan.title, doc: among } },
      ]),
  }),
  play: async ({ canvas }) => {
    const [bar] = await canvas.findAllByRole("banner");
    await userEvent.click(await within(bar!).findByRole("button", { name: /^More for/ }));
    await userEvent.click(await body().findByRole("menuitem", { name: "History" }));
    const beside = await canvas.findByRole("complementary", { name: "History" });
    const day = await within(beside).findByRole("region", { name: "Sat, 12 Dec" });
    await userEvent.click(within(day).getByRole("button"));
    const version = within(await canvas.findByRole("region", { name: "An old Version" }));
    await expect(await version.findByRole("link", { name: "Habits this week" })).toBeVisible();
    await expect(version.queryByRole("button", { name: /^More for the Custom/ })).toBeNull();
  },
});

/** What Claude put in, as its chat shows it: only which one it is. */
export const PutInByClaude = meta.story({
  parameters: { layout: "padded" },
  beforeEach: weeks(docOf(before)).beforeEach,
  render: () => (
    <div className="max-w-xl">
      <PageChanges
        id={plan.id}
        title={plan.title}
        changes={[
          { type: "edited", format: pageFormat, passages: [{ before: [], after: [block] }] },
        ]}
      />
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("link", { name: "Habits this week" })).toBeVisible();
    await expect(document.querySelector("iframe")).toBeNull();
  },
});
