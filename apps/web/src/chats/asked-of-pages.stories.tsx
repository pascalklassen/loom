import type { Page } from "@loom/contract";
import { expect, waitFor } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import { phone } from "../../.storybook/database-story.ts";
import type { Canvas } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { databasePage, templates } from "../databases/database-samples.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { AskedOfPages } from "./asked-of-pages.tsx";

// All that a call of one of Loom's tools asks for, on the card that asks the person: nothing
// of it goes unsaid. Each kind of change to a Page is in the chat's own stories.

const meta = preview.meta({
  component: AskedOfPages,
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      // As the card it stands in.
      <div className="max-w-208 rounded-xl bg-needs-you px-3.5 py-3 text-row text-strong">
        <Story />
      </div>
    ),
  ],
  beforeEach: seeded((queryClient) => {
    queryClient.setQueryData<Page[]>(pagesQuery.queryKey, [databasePage, templates.pruning.page]);
  }),
});

const database = `/pages/${databasePage.id}`;

async function says(canvas: Canvas, lines: readonly string[]) {
  for (const line of lines) await expect(await canvas.findByText(line)).toBeInTheDocument();
}

const byThemselves = {
  tool: "change_database",
  input: {
    database,
    change: [
      {
        property: "State",
        rules: [{ becomes: "Done", sets: [{ property: "Finished", to: "today" }] }],
      },
      { property: "Cost", formula: "[Hours] * 80" },
      { property: "Due", remind: [{ before: 1, at: "18:00" }] },
      { property: "Updated", setToToday: { newRows: true, whenChanged: ["State"] } },
      { property: "Shop", filledByClaude: "The shop, by its name" },
    ],
    dueDate: "Due",
    waits: { by: "After", starts: "Due" },
    quickNote: ["Size", "Due"],
    repeats: [
      {
        template: `/pages/${templates.pruning.page.id}`,
        unit: "year",
        from: "2027-02-01",
        date: "Due",
      },
    ],
  },
} as const;

/** What goes on by itself afterwards: Rules, a Formula, reminders, rows that wait and repeat. */
export const WhatGoesOnByItself = meta.story({
  args: byThemselves,
  play: async ({ canvas }) => {
    await says(canvas, [
      "State: when it becomes Done, sets Finished to today",
      "Cost: worked out as [Hours] * 80",
      "Due: reminds the day before at 18:00",
      "Shop: Claude fills it in: “The shop, by its name”",
      "Due is the due date",
      "Rows wait for those they link to by After",
      "Rows that wait move along by Due",
      "Quick note asks for the title, Size and Due",
      "“Prune a tree” makes rows by itself: every year on 1 Feb, from 1 Feb 2027",
    ]);
    // What is out of sight is hinted at, until the end of it shows.
    const box = canvas.getByRole("group", { name: "Pages" });
    await expect(await canvas.findByText("More below")).toBeVisible();
    box.scrollTop = box.scrollHeight;
    await waitFor(() => expect(canvas.queryByText("More below")).toBeNull());
    box.scrollTop = 0;
    await canvas.findByText("More below");
  },
});

/** In the longer language, on a phone. */
export const InGermanOnAPhone = meta.story({
  args: byThemselves,
  globals: { ...phone, language: "de-DE" },
  play: async ({ canvas }) => {
    await says(canvas, [
      "State: wird sie Done, setzt sie Finished auf heute",
      "Cost: berechnet als [Hours] * 80",
      "Zeilen warten über After auf andere",
    ]);
  },
});

const views = {
  tool: "change_database",
  input: {
    database,
    views: [
      {
        view: "Open",
        groups: { property: "Due", step: "week" },
        totals: [
          { property: "Title", total: "count" },
          { property: "Hours", total: "sum", label: "Left this week" },
        ],
        colours: [{ property: "Due", test: "before-today", colour: "red" }],
        widths: { Title: 320, Size: null },
        opens: "center",
      },
      { name: "Photos", layout: "gallery", gallery: { size: "large", preview: true } },
      { name: "Overview", layout: "dashboard", tiles: [{ view: "Open", wide: true }] },
    ],
  },
} as const;

/** How Views are drawn, grouped, added up and colored. */
export const HowViewsLook = meta.story({
  args: views,
  play: async ({ canvas }) => {
    await says(canvas, [
      "“Open”: grouped by the week of Due",
      "“Open”: works out Count, Sum Hours (as “Left this week”)",
      "“Open”: rows are red where Due is before today",
      "“Open”: column widths Title 320 px, Size to fit",
      "“Open”: rows open centered",
      "“Photos”: large cards",
      "“Overview”: shows the View Open (full width)",
    ]);
  },
});

export const HowViewsLookInGerman = meta.story({
  args: views,
  globals: { language: "de-DE" },
  play: async ({ canvas }) => {
    await says(canvas, [
      "„Open“: Farbe Rot für Zeilen mit Due liegt vor heute",
      "„Overview“: zeigt die Ansicht Open (volle Breite)",
    ]);
  },
});

/** Which rows it looks for, when it only reads. */
export const LookingForRows = meta.story({
  args: {
    tool: "find",
    input: {
      in: database,
      where: [
        { property: "State", not: "Done" },
        { property: "Hours", from: 3 },
      ],
    },
  },
  play: async ({ canvas }) => {
    await says(canvas, [
      "Jobs in the garden",
      "Only rows where State is not Done and Hours is 3 or more",
    ]);
  },
});

const longTitle = "Everything that has to be done in the garden before the first frost comes";

/** A long name is never cut: there is nothing to fold open. */
export const InAPageWithALongName = meta.story({
  args: { tool: "find", input: { words: "compost", in: database } },
  globals: phone,
  beforeEach: seeded((queryClient) => {
    queryClient.setQueryData<Page[]>(pagesQuery.queryKey, [{ ...databasePage, title: longTitle }]);
  }),
  play: async ({ canvas }) => {
    const name = await canvas.findByText(longTitle);
    await expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
  },
});

/** Each step on a copy, in the words it would have by itself. */
export const StepsOnACopy = meta.story({
  args: {
    tool: "try_out",
    input: {
      steps: [
        {
          tool: "create",
          input: { pages: [{ title: "Test", in: database, values: { Hours: 3 } }] },
        },
        { tool: "press", input: { page: "/pages/new-1", button: "Paid" } },
        { tool: "to_day", input: { day: "2027-02-01" } },
      ],
    },
  },
  play: async ({ canvas }) => {
    await says(canvas, [
      "1. Make",
      "Hours: 3",
      "2. Press “Paid”",
      "in new Page 1 of the copy",
      "3. Let the days go by until 1 Feb 2027",
    ]);
  },
});

/** A newer Loom may ask for more than this window has words for: it stands as it was given. */
export const WithoutWordsYet = meta.story({
  args: {
    tool: "change_database",
    input: { database, dueDate: "Due", glow: { color: "green", at: "night" } },
  },
  play: async ({ canvas }) => {
    await says(canvas, ["Due is the due date", 'glow: {"color":"green","at":"night"}']);
  },
});
