import { newView } from "@loom/databases";
import { readPage } from "@loom/pages";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { blockCodeQuery, drawsViewsQuery } from "../blocks/block-query.ts";
import { habits } from "../blocks/block-samples.ts";
import {
  databasePage,
  idOf,
  jobs,
  picked,
  seedDatabase,
  seedToday,
  setupOf,
  tenRows,
} from "../databases/database-samples.ts";
import { trashQuery } from "../trash/trash-query.ts";
import { docOf, heading, inLook, line, pageIds, samplePage } from "./page-samples.ts";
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
const { id: _id, position: _at, ...settings } = newView({ name: "", shown: [jobs.who.id] }, 0, "");
const text = docOf(
  inLook("Warning", heading(1, "Before the frost"), line("Drain the pipes.")),
  { type: "view", attrs: { database: garden.id, ...settings, name: null } },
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

/** All that is in it, in its look, and nothing to change it with. */
export const Seen = meta.story({
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(first!.page.title)).toBeVisible();
    await expect(canvas.getByRole("group", { name: "Warning" })).toHaveTextContent("Drain");
    await waitFor(() => expect(canvas.getByTitle(week.title)).toBeVisible());
    await expect(canvas.queryByRole("textbox")).toBeNull();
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
