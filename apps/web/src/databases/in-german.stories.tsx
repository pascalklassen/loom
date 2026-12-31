import { titleColumn, type ViewCondition } from "@loom/contract";
import { expect, waitFor, within } from "storybook/test";
import { body, gardenJobs, phone } from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import {
  finish,
  jobs,
  optionIn,
  picked,
  takes,
  tenRows,
  tenTasks,
  tenThatTake,
  type SampleRow,
  type SampleView,
} from "./database-samples.ts";

// The screens of a Database in German, where the words are longest: its Views, the panels of
// a View and of a Property, and the same on a phone.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
  globals: { language: "de-DE" },
});

const german = { language: "de-DE" };
const { state, size } = picked;
const { due, who, hours } = jobs;
const properties = [state, who, due, size, hours];
const rows: SampleRow[] = tenRows.map(({ page, values }, index) => ({
  page,
  values: { ...values, ...tenTasks[index]!.values },
}));
const fence = rows[1]!;
const isOpen: ViewCondition = { property: state.id, test: "not", value: "done" };
const isSmall: ViewCondition = {
  property: size.id,
  test: "is",
  value: optionIn(size, "Small").id,
};

const inViews = (view: SampleView, more: Parameters<typeof gardenJobs>[0] = {}) =>
  gardenJobs({ rows, properties, views: [view, { name: "Tabelle" }], ...more });

type UserEvent = { click: (at: Element) => Promise<unknown> };
const button = (canvas: Canvas, name: string | RegExp) => canvas.findByRole("button", { name });
const item = (name: string | RegExp) => body().findByRole("menuitem", { name });
const panelCalled = async (name: string) => {
  const panel = await body().findByRole("dialog", { name });
  await waitFor(() => expect(panel).toBeVisible());
  return within(panel);
};
const column = async (canvas: Canvas, name: string) =>
  within(await canvas.findByRole("group", { name: "Eigenschaften" })).findByRole("button", {
    name,
  });
const setupOf = async (canvas: Canvas, userEvent: UserEvent, name: string) => {
  await userEvent.click(await column(canvas, name));
  await userEvent.click(await item("Bearbeiten"));
  return panelCalled("Eigenschaft");
};

/** Asked of the titles, in the longer of the two tests. */
const hasNoFence = { property: titleColumn, test: "lacks", value: "fence" } as const;

/** A table and the menu of one of its columns. */
export const MenuOfAColumn = meta.story({
  ...inViews({ name: "Alle", totals: [{ property: hours.id, total: "sum" }] }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await column(canvas, "Due"));
    await expect(await item("In dieser Ansicht ausblenden")).toBeVisible();
    await expect(await item(/^Nach links/)).toBeVisible();
  },
});

/** The menu of a View. */
export const MenuOfAView = meta.story({
  ...inViews({ name: "Alle" }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await button(canvas, "Mehr für die Ansicht Alle"));
    await expect(await item("Eigenschaften")).toBeVisible();
    await expect(await item(/^Nach links/)).toHaveTextContent("Hier ist der Anfang.");
  },
});

/** "All of these" stands inside its sentence. */
export const Filter = meta.story({
  ...inViews({ name: "Klein und offen", filters: [isOpen, isSmall, hasNoFence] }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await button(canvas, /^Filter/));
    const panel = await panelCalled("Filter");
    await expect(
      panel.getByRole("button", { name: "Wie viel zutreffen muss: alles" }),
    ).toBeVisible();
    await expect(
      panel.getByRole("button", { name: "Bedingung für State entfernen" }),
    ).toBeVisible();
  },
});

/** A group says how many of its own lines must be true, a step further in. */
export const FilterWithAGroup = meta.story({
  ...inViews({
    name: "Klein oder bald",
    filters: [
      isOpen,
      { match: "any", filters: [isSmall, { property: due.id, test: "next-7-days" }] },
    ],
  }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await button(canvas, "Filter 3"));
    const panel = await panelCalled("Filter");
    await expect(
      panel.getByRole("button", {
        name: "Wie viel aus der Gruppe zutreffen muss: irgendetwas",
      }),
    ).toBeVisible();
    await expect(panel.getByRole("button", { name: "Zur Gruppe hinzufügen" })).toBeVisible();
  },
});

/** A day a Date is compared with. */
export const FilterByADay = meta.story({
  ...inViews({
    name: "Später",
    filters: [
      { property: due.id, test: "next-week" },
      { property: due.id, test: "before", value: "2027-01-05" },
    ],
  }),
  globals: { ...german, ...phone },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await button(canvas, /^Filter/));
    const panel = await panelCalled("Filter");
    await expect(
      panel.getByRole("button", { name: "Der Tag, mit dem Due verglichen wird: 5. Jan. 2027" }),
    ).toBeVisible();
  },
});

/** Rows found by their words, on a phone. */
export const FindingRowsOnAPhone = meta.story({
  ...inViews({ name: "Klein und offen", filters: [isOpen] }),
  globals: { ...german, ...phone },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await button(canvas, "Mehr für die Ansicht Klein und offen"));
    await userEvent.click(await item("Zeilen suchen"));
    await userEvent.keyboard("tauchboot");
    await expect(await canvas.findByText("Keine Zeile enthält diese Wörter.")).toBeVisible();
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
});

/** The setup of a Number: a label stands beside each of its three choices. */
export const SetupOfANumber = meta.story({
  ...inViews({ name: "Alle" }),
  play: async ({ canvas, userEvent }) => {
    const panel = await setupOf(canvas, userEvent, "Hours");
    await expect(panel.getByRole("button", { name: "Aussehen: Einfache Zahl" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Dezimalen: Nach Bedarf" })).toBeVisible();
  },
});

/** The setup of a Date: today by itself, and what it reminds of. */
export const SetupOfADate = meta.story({
  ...inViews(
    { name: "Alle" },
    {
      properties: [
        state,
        who,
        {
          ...due,
          todayWhen: { made: true, changed: [who.id] },
          remind: [{ before: 1, at: "09:00" }],
        },
      ],
    },
  ),
  play: async ({ canvas, userEvent }) => {
    const panel = await setupOf(canvas, userEvent, "Due");
    await expect(panel.getByText("Erinnere mich")).toBeVisible();
    await expect(panel.getByRole("button", { name: /^Erinnerung 1: wann/ })).toBeVisible();
  },
});

/** The setup of a Button. */
export const SetupOfAButton = meta.story({
  ...inViews({ name: "Alle" }, { properties: [state, finish] }),
  play: async ({ canvas, userEvent }) => {
    const panel = await setupOf(canvas, userEvent, "Finish");
    await expect(panel.getByText("Ein Druck setzt")).toBeVisible();
  },
});

/** Another type that not every value fits. */
export const ATypeThatDoesntFit = meta.story({
  ...inViews({ name: "Alle" }, { rows: tenThatTake, properties: [who, takes] }),
  play: async ({ canvas, userEvent }) => {
    const panel = await setupOf(canvas, userEvent, "Takes");
    await userEvent.click(panel.getByRole("button", { name: /^Typ: / }));
    await userEvent.click(await item("Zahl"));
    const question = await panel.findByRole("group", { name: "Zu Zahl ändern?" });
    await expect(question).toHaveTextContent(
      "2 von 9 Werten passen nicht, zum Beispiel „a morning“ oder „two hours“. Diese werden leer.",
    );
  },
});

/** A day is picked, with the four usual ones in one line. */
export const PickingADay = meta.story({
  ...inViews({ name: "Alle" }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await button(canvas, /^Due von Mend the fence/));
    const panel = await panelCalled("Due von Mend the fence");
    await expect(panel.getByRole("button", { name: "In 1 Woche" })).toBeVisible();
  },
});

/** A month, whose days are called "Mo", "Di". */
export const Calendar = meta.story({
  ...inViews({ name: "Kalender", layout: "calendar", on: due.id, shown: [who.id] }),
  play: async ({ canvas }) => {
    await canvas.findByRole("table", { name: "Dezember 2026" });
    await expect(canvas.getAllByRole("columnheader")[0]).toHaveTextContent(/^Mo$/);
    await expect(await button(canvas, "2 Zeilen ohne Tag")).toBeVisible();
  },
});

/** A chart that adds up. */
export const Chart = meta.story({
  ...inViews({
    name: "Stunden",
    layout: "chart",
    groups: { property: due.id, step: "month" },
    totals: [{ property: hours.id, total: "sum" }],
    chart: { kind: "line", running: true },
  }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/fortlaufend addiert/)).toBeVisible();
  },
});

/** A board whose Property was deleted says so. */
export const BoardWithoutColumns = meta.story({
  ...inViews(
    { name: "Board", layout: "board", by: state.id },
    { properties: [{ ...state, deleted: true }, size, who] },
  ),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText(
        "Dieses Board hatte seine Spalten aus State, aber das wurde gelöscht.",
      ),
    ).toBeVisible();
    await expect(await button(canvas, "State wiederherstellen")).toBeVisible();
  },
});

/** The filter as a sheet on a phone. */
export const FilterOnAPhone = meta.story({
  ...inViews({ name: "Klein und offen", filters: [isOpen, isSmall, hasNoFence] }),
  globals: { ...german, ...phone },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await button(canvas, /^Filter/));
    await panelCalled("Filter");
    const { right } = canvas
      .getByRole("button", { name: "Vorlagen", hidden: true })
      .getBoundingClientRect();
    await expect(right).toBeLessThanOrEqual(window.innerWidth - 16);
  },
});

/** A day picked on a phone, where the four usual ones are higher. */
export const DayOnAPhone = meta.story({
  ...inViews({ name: "Alle" }, { at: fence.page }),
  globals: { ...german, ...phone },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await button(canvas, /^Due von Mend the fence/));
    await panelCalled("Due von Mend the fence");
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
});
