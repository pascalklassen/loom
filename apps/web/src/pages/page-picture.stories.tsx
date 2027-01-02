import type { DatabaseSetup, View } from "@loom/contract";
import { newView } from "@loom/databases";
import { readPage } from "@loom/pages";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { blockCodeQuery, drawsViewsQuery } from "../blocks/block-query.ts";
import { habits } from "../blocks/block-samples.ts";
import {
  databasePage,
  finish,
  finished,
  idOf,
  jobs,
  picked,
  seedDatabase,
  seedToday,
  setupOf,
  tenRows,
  tenToFinish,
} from "../databases/database-samples.ts";
import { trashQuery } from "../trash/trash-query.ts";
import {
  docOf,
  heading,
  inLook,
  line,
  pageIds,
  samplePage,
  tabs,
  type Block,
} from "./page-samples.ts";
import { PagePicture } from "./page-picture.tsx";
import { pagesQuery } from "./pages-query.ts";

// A Page in the pictures that Claude gets to look at it. What takes them is a window of the
// desktop app's: e2e/custom-blocks.spec.ts.

const garden = databasePage;
const week = samplePage(idOf("ba", 9400), "Habits this week", 10, { block: true });
const plan = samplePage(pageIds.plan, "Beds for next year", 50, {
  icon: "🌱",
  style: {
    cover: {
      of: { type: "gradient", colours: ["#a5d0d8", "#2f6d8c"], angle: 135 },
      height: "low",
      at: 50,
    },
    colour: { main: "#3d7ea6", tint: "soft" },
    looks: [{ name: "Warning", colour: "#b3541e", fill: "soft", edge: "side", words: "theme" }],
  },
});
const settingsOf = (asked: Partial<View> = {}) => {
  const {
    id: _id,
    position: _at,
    ...settings
  } = newView({ name: "", shown: [jobs.who.id], ...asked }, 0, "");
  return settings;
};
/** A block with Views of the jobs in the garden. */
const viewOf = (attrs: Record<string, unknown> = {}): Block => ({
  type: "view",
  attrs: { database: garden.id, ...settingsOf(), name: null, ...attrs },
});
const text = docOf(
  inLook("Warning", heading(1, "Before the frost"), line("Drain the pipes.")),
  viewOf(),
  { type: "customBlock", attrs: { block: week.id } },
  line("Then water them."),
);
const [first] = tenRows;

const meta = preview.meta({
  component: PagePicture,
  parameters: { layout: "fullscreen" },
  args: { page: plan, doc: readPage(text), mayDraw: new Set([garden.id, week.id]) },
  beforeEach: seeded((queryClient: QueryClient) => {
    queryClient.setQueryData(pagesQuery.queryKey, [
      plan,
      garden,
      week,
      ...tenRows.map(({ page }) => page),
    ]);
    queryClient.setQueryData(trashQuery.queryKey, []);
    queryClient.setQueryData(blockCodeQuery(week).queryKey, habits);
    queryClient.setQueryData(drawsViewsQuery(week.id).queryKey, []);
    seedDatabase(queryClient, garden.id, setupOf([picked.state, jobs.who]), tenRows);
    seedToday(queryClient);
  }),
});

/** The same jobs, with a Button that finishes one. */
const withButton = (setup: DatabaseSetup = setupOf([picked.state, finished, finish])) => ({
  beforeEach: seeded((queryClient: QueryClient) =>
    seedDatabase(queryClient, garden.id, setup, tenToFinish),
  ),
});

/** All that is in it, in its look, with the buttons that the person has there. */
export const Seen = meta.story({
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(first!.page.title)).toBeVisible();
    await expect(canvas.getByRole("group", { name: "Warning" })).toHaveTextContent("Drain");
    await waitFor(() => expect(canvas.getByTitle(week.title)).toBeVisible());
    await expect(canvas.getByRole("button", { name: "New row" })).toBeVisible();
    await expect(canvas.queryByText("This chat doesn't see what stands here.")).toBeNull();
  },
});

/** What the chat doesn't see is only said to be there: no rows, no name and no code of it. */
export const WhatTheChatDoesNotSee = meta.story({
  args: { mayDraw: new Set() },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findAllByText("This chat doesn't see what stands here."),
    ).toHaveLength(2);
    await expect(canvas.getByText("Then water them.")).toBeVisible();
    await expect(canvas.queryByText(first!.page.title)).toBeNull();
    await expect(canvas.queryByText(garden.title)).toBeNull();
    await expect(canvas.queryByTitle(week.title)).toBeNull();
  },
});

/** The page of a Database has its rows in the place of a text. */
export const ADatabase = meta.story({
  args: { page: garden, doc: readPage(docOf(line(""))) },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(first!.page.title)).toBeVisible();
    await expect(canvas.getByRole("heading", { name: garden.title })).toBeVisible();
  },
});

/** A View that shows its rows alone does so here, with the Button in each. */
export const ControlsHidden = meta.story({
  args: {
    doc: readPage(docOf(viewOf({ shown: [picked.state.id, finish.id], hidesControls: true }))),
  },
  ...withButton(),
  play: async ({ canvas }) => {
    await expect((await canvas.findAllByRole("button", { name: /^Finish/ }))[0]).toBeVisible();
    for (const name of [/^Filter/, /^Sort/, "New row"]) {
      await expect(canvas.queryByRole("button", { name })).toBeNull();
    }
  },
});

/** Nobody turns to another tab: the first shows as it does to the person, the others under it. */
export const EachTabOfAView = meta.story({
  args: {
    doc: readPage(
      docOf(
        viewOf({
          name: "Everything",
          more: [
            settingsOf({
              name: "Done",
              filters: [{ property: picked.state.id, test: "is", value: "done" }],
            }),
            settingsOf({ name: "Board", layout: "board", by: picked.state.id }),
          ],
        }),
      ),
    ),
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findAllByRole("tab")).toHaveLength(3);
    await expect(canvas.getByRole("tab", { name: "Everything" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(canvas.getAllByRole("tabpanel")).toHaveLength(3);
    await expect(canvas.getByText("Done", { selector: "p" })).toBeVisible();
    await expect(canvas.getByText("Board", { selector: "p" })).toBeVisible();
    // The Board's own columns.
    await expect(canvas.getAllByRole("region").length).toBeGreaterThan(1);
  },
});

/** So it is with tabs that hold blocks of the text. */
export const EachTabOfTheText = meta.story({
  args: {
    doc: readPage(
      docOf(
        tabs(
          ["Overview", [line("Beans go along the south fence.")], "🌱"],
          ["Jobs", [line("What is left to do."), viewOf()], "🔨"],
          ["Last year", [line("Too much rain.")]],
        ),
      ),
    ),
  },
  play: async ({ canvas }) => {
    const names = within(await canvas.findByRole("tablist", { name: "Tabs" }));
    await expect(names.getAllByRole("tab")).toHaveLength(3);
    for (const words of ["Beans go along the south fence.", "Too much rain."]) {
      await expect(canvas.getByText(words)).toBeVisible();
    }
    // The first one's name is on its tab alone.
    await expect(canvas.getAllByText("Overview")).toHaveLength(1);
    await expect(canvas.getAllByText("Last year")).toHaveLength(2);
  },
});

/** A locked Page has its rows to use, and nothing to set their View up with. */
export const Locked = meta.story({
  args: {
    page: { ...plan, locked: true },
    doc: readPage(docOf(viewOf({ shown: [picked.state.id, finish.id] }))),
  },
  ...withButton(),
  play: async ({ canvas }) => {
    await expect((await canvas.findAllByRole("button", { name: /^Finish/ }))[0]).toBeVisible();
    await expect(canvas.queryByRole("button", { name: /^Filter/ })).toBeNull();
  },
});

/** A row has its Properties over its text, the Button among them. */
export const ARow = meta.story({
  args: { page: tenToFinish[1]!.page, doc: readPage(docOf(line("Two boards are loose."))) },
  ...withButton(),
  play: async ({ canvas }) => {
    const properties = within(await canvas.findByLabelText("Properties"));
    await expect(
      properties.getByRole("button", { name: "Finish of Mend the fence" }),
    ).toBeVisible();
  },
});
