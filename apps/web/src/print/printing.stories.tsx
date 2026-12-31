import type { QueryClient } from "@tanstack/react-query";
import { toHex } from "@loom/ui/lib/colour";
import { loomTheme } from "@loom/ui/lib/theme";
import { expect, fn, screen, userEvent, waitFor, within } from "storybook/test";
import { cornerMore } from "../../.storybook/app-at.ts";
import { gardenJobs } from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import { writingOn, type Canvas, type Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import {
  eachType,
  jobs,
  picked,
  sixtyRows,
  tenRows,
  tenTasks,
  type SampleView,
} from "../databases/database-samples.ts";
import { host } from "../host.ts";
import {
  code,
  docOf,
  equation,
  equationBlock,
  everyBlock,
  line,
  lineWith,
  pageIds,
  samplePage,
  tabs,
} from "../pages/page-samples.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { blockCodeQuery, drawsViewsQuery } from "../blocks/block-query.ts";
import { habits } from "../blocks/block-samples.ts";

// A Page on its way to paper. The sheet it is printed as is out of sight in Loom; here it lies
// over everything. How it breaks into several, only paper says: e2e/printing.spec.ts.

const print = fn(() => {}).mockName("print");
const inTheApp = {
  save: fn(async (name: string): Promise<string | null> => `/home/pascal/Documents/${name}.pdf`),
  open: fn(async () => {}),
  print: fn(async () => {}),
};

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [
    withKeyboardShortcuts,
    (Story) => (
      <>
        <style>
          {`[data-print-sheet] { left: 0 !important; z-index: 100; min-height: 100vh;
            background: var(--background); box-shadow: 0 0 0 100vmax var(--sidebar); }`}
        </style>
        <Story />
      </>
    ),
  ],
  beforeEach: () => {
    const { print: ofBrowser } = window;
    const { pdf } = host;
    window.print = print.mockClear();
    host.pdf = undefined;
    return () => {
      window.print = ofBrowser;
      host.pdf = pdf;
    };
  },
});

const page = samplePage(pageIds.plan, "What a Page holds", 50, { icon: "🌱" });
const inDesktopApp = () => {
  host.pdf = inTheApp;
  for (const each of Object.values(inTheApp)) each.mockClear();
};

/** The sheet, once it is all drawn and on its way. */
async function printed(canvas: Canvas, item = "Print or save as PDF…"): Promise<Canvas> {
  await userEvent.click(await cornerMore(canvas));
  await userEvent.click(await screen.findByRole("menuitem", { name: new RegExp(`^${item}`) }));
  await waitFor(() => expect(print).toHaveBeenCalledOnce(), { timeout: 10_000 });
  return within(sheet()!);
}
const sheet = () => document.querySelector<HTMLElement>("[data-print-sheet]");
/** In a toast, once it has come in. */
const says = (words: string) =>
  waitFor(() => expect(screen.getByText(words)).toBeVisible(), { timeout: 10_000 });
/** The person closes the browser's dialog, and is back at Loom. */
async function dialogClosed() {
  window.dispatchEvent(new Event("afterprint"));
  await new Promise((done) => setTimeout(done));
  window.dispatchEvent(new PointerEvent("pointermove"));
  await waitFor(() => expect(sheet()).toBeNull());
}

/** All of its text, also what is folded, and nothing to press. */
export const APage = meta.story({
  ...writingOn(page, everyBlock),
  play: async ({ canvas }) => {
    const paper = await printed(canvas);
    await expect(document.title).toBe("What a Page holds");
    await expect(sheet()).toHaveTextContent("Comments, and a Page that two people write on.");
    await expect(paper.queryByText("Copy")).not.toBeVisible();
  },
});

/** A website is a link there, with all of its address. */
export const AWebsite = meta.story({
  ...writingOn(
    page,
    docOf(
      line("How the beds are built:"),
      { type: "embed", attrs: { address: "https://garden.example/raised-beds", height: "medium" } },
      line("The boards come in March."),
    ),
  ),
  play: async ({ canvas }) => {
    const paper = await printed(canvas);
    await expect(paper.getByRole("link", { name: /raised-beds/, hidden: true })).toBeVisible();
    await expect(sheet()!.querySelector("iframe, button")).toBeNull();
  },
});

const covered = samplePage(pageIds.plan, "What a Page holds", 50, {
  icon: "🌱",
  style: {
    cover: {
      of: { type: "gradient", colours: ["#e4eaef", "#aebdca"], angle: 135 },
      height: "medium",
      at: 50,
    },
  },
});

/** Tabs are all there, one under the other, each with its name over it. */
export const WithTabs = meta.story({
  ...writingOn(
    page,
    docOf(
      line("What the garden needs:"),
      tabs(
        ["Beds", [line("Beans go along the fence.")], "🌱"],
        ["Paths", [line("Gravel, two tons of it.")]],
      ),
    ),
  ),
  play: async ({ canvas }) => {
    const paper = await printed(canvas);
    await expect(paper.getByRole("group", { name: "Paths", hidden: true })).toBeVisible();
    await expect(paper.getByText("Gravel, two tons of it.")).toBeVisible();
    await expect(paper.queryByRole("tab", { hidden: true })).toBeNull();
  },
});

/** Its cover is over it, without what changes it. */
export const WithACover = meta.story({
  ...writingOn(covered, everyBlock),
  play: async ({ canvas }) => {
    const paper = await printed(canvas);
    await expect(paper.getByLabelText("Cover")).toBeVisible();
    await expect(paper.queryByText("Change cover")).toBeNull();
  },
});

/** Equations are drawn on it too; one that is wider than the sheet gets as small as it has to. */
export const WithEquations = meta.story({
  ...writingOn(
    page,
    docOf(
      lineWith("A round bed has ", equation("A = \\pi r^2"), "."),
      equationBlock("V = \\sum_{i=1}^{n} \\frac{A_i \\, d}{1000}"),
      equationBlock(Array.from({ length: 24 }, (_, nth) => `a_{${nth + 1}}`).join(" + ")),
    ),
  ),
  play: async ({ canvas }) => {
    await printed(canvas);
    await expect(sheet()!.querySelectorAll(".katex")).toHaveLength(3);
    for (const each of sheet()!.querySelectorAll(".equation-block .equation > *")) {
      await expect(each.scrollWidth).toBeLessThanOrEqual(each.clientWidth + 1);
    }
  },
});

/** A diagram is drawn for the sheet, light also where Loom is dark, before it prints. */
export const WithADiagram = meta.story({
  ...writingOn(page, docOf(line("In summer:"), code("mermaid", "flowchart LR", "  dry --> water"))),
  play: async ({ canvas }) => {
    await printed(canvas);
    const drawn = sheet()!.querySelector(".diagram svg")!;
    await expect(drawn).toHaveTextContent("water");
    await expect(drawn.outerHTML).toContain(toHex(loomTheme.light.tokens["background"]!));
    await expect(sheet()!.querySelector("pre")).not.toBeVisible();
  },
});

/** Once the browser's dialog is closed, the Page is as it was. */
export const Printed = meta.story({
  ...writingOn(page, everyBlock),
  play: async ({ canvas }) => {
    await printed(canvas);
    await dialogClosed();
    await expect(document.title).toBe("What a Page holds – Loom");
  },
});

/** Every row of a Database, however many show in Loom, and the totals under them. */
export const ADatabase = meta.story({
  ...gardenJobs({
    rows: sixtyRows,
    views: [{ name: "Table", totals: [{ property: jobs.hours.id, total: "sum" }] }],
  }),
  play: async ({ canvas }) => {
    await printed(canvas);
    await expect(sheet()!.querySelectorAll("tbody tr")).toHaveLength(sixtyRows.length);
    await expect(sheet()!.querySelector("tfoot")).toHaveTextContent(/^Sum/);
  },
});

/** More columns than a sheet has room for: they are made smaller, and none is cut off. */
export const AWideTable = meta.story({
  ...gardenJobs({ properties: [picked.state, picked.size, picked.needs, ...eachType] }),
  play: async ({ canvas }) => {
    await printed(canvas);
    const { width } = sheet()!.getBoundingClientRect();
    const table = sheet()!.querySelector("table")!.getBoundingClientRect();
    await expect(table.width).toBeLessThanOrEqual(width + 1);
  },
});

const rows = tenRows.map(({ page: row, values }, index) => ({
  page: row,
  values: { ...values, ...tenTasks[index]!.values },
}));
const views: SampleView[] = [
  { name: "Board", layout: "board", by: picked.state.id },
  { name: "Table" },
];

/** The View that shows, by its name, and not the others. */
export const ABoard = meta.story({
  ...gardenJobs({ rows, properties: [picked.state, jobs.who, jobs.due], views }),
  play: async ({ canvas }) => {
    const paper = await printed(canvas);
    await expect(paper.getByText("Board")).toBeVisible();
    await expect(paper.queryByText("Table")).toBeNull();
  },
});

/** A row has its values over its text; one without a value isn't there. */
export const ARow = meta.story({
  ...gardenJobs({ at: tenRows[1]!.page }),
  play: async ({ canvas }) => {
    const paper = await printed(canvas);
    await expect(paper.getByText(jobs.who.name)).toBeVisible();
    await expect(paper.queryByText("Empty")).toBeNull();
    // Not "Today", which it isn't for who reads it.
    await expect(paper.getByText("15 Dec 2026")).toBeVisible();
  },
});

/** What a Custom block draws. */
export const ACustomBlock = meta.story({
  ...writingOn(
    samplePage(pageIds.plan, "Habits this week", 50, { block: true }),
    docOf(code("html", habits)),
  ),
  play: async ({ canvas }) => {
    await printed(canvas);
    await expect(sheet()!.querySelector("iframe")!.clientHeight).toBeGreaterThan(20);
  },
});

const inText = samplePage("9a000000-0000-4000-8000-0000000000c1", "Habits this week", 10, {
  block: true,
});
const withBlock = writingOn(
  samplePage(pageIds.plan, "Good weeks", 50),
  docOf(line("What I did."), { type: "customBlock", attrs: { block: inText.id } }),
);
/** One among the words of a Page, under its name. */
export const ACustomBlockInAText = meta.story({
  ...withBlock,
  beforeEach: ({ loaded }: { loaded: Loaded }) => {
    const undo = withBlock.beforeEach({ loaded });
    const queryClient = loaded.queryClient as QueryClient;
    queryClient.setQueryData(pagesQuery.queryKey, (pages = []) => [...pages, inText]);
    queryClient.setQueryData(blockCodeQuery(inText).queryKey, habits);
    queryClient.setQueryData(drawsViewsQuery(inText.id).queryKey, []);
    return undo;
  },
  play: async ({ canvas }) => {
    const paper = await printed(canvas);
    await expect(paper.getByText("Habits this week")).toBeVisible();
    await expect(sheet()!.querySelector("iframe")!.clientHeight).toBeGreaterThan(20);
  },
});

/** The desktop app asks where the file goes, and says where it is. */
export const SavedAsPdf = meta.story({
  ...writingOn(page, everyBlock),
  beforeEach: [writingOn(page, everyBlock).beforeEach, inDesktopApp],
  play: async ({ canvas }) => {
    await userEvent.click(await cornerMore(canvas));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Save as PDF…" }));
    await says("Saved as PDF");
    await expect(inTheApp.save).toHaveBeenCalledExactlyOnceWith("What a Page holds");
    await expect(sheet()).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    await expect(inTheApp.open).toHaveBeenCalledOnce();
  },
});

/** Without a printer, say. */
export const NotPrinted = meta.story({
  ...writingOn(page, everyBlock),
  beforeEach: [
    writingOn(page, everyBlock).beforeEach,
    inDesktopApp,
    () => void inTheApp.print.mockRejectedValueOnce(new Error("No printers available")),
  ],
  play: async ({ canvas }) => {
    await canvas.findByRole("textbox", { name: "Text" });
    await userEvent.keyboard("{Control>}p{/Control}");
    await says("Couldn't print the Page");
    await expect(screen.getByText(/No printers available/)).toBeVisible();
    await expect(sheet()).toBeNull();
  },
});
