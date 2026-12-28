import type { ReactNode } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { nowhere, WorkbenchPlaceContext, type WorkbenchPlace } from "../workbench/place.ts";
import { TabOpenerContext } from "../workbench/tab-opener.ts";
import { CodeSearchPanel } from "./code-search-panel.tsx";
import { foundIn, foundLoom, longFile, seedFound, seedSearching } from "./file-samples.ts";

// Search in Code at the right sidebar's width. On a phone, and from the
// keyboard: the stories of the workbench.

/** What the panel asks the workbench to open. */
const openTab = fn();

const checkout = { projectId: "loom" };

/** The panel at a place, as wide as the right sidebar. */
const at = (place: WorkbenchPlace) => ({
  decorators: [
    (Story: () => ReactNode) => (
      <WorkbenchPlaceContext value={place}>
        <TabOpenerContext value={openTab}>
          <div className="h-140 w-68 bg-sidebar text-sidebar-foreground">
            <Story />
          </div>
        </TabOpenerContext>
      </WorkbenchPlaceContext>
    ),
  ],
});

const meta = preview.meta({
  component: CodeSearchPanel,
  tags: ["ai-generated"],
  ...at({ projectId: "loom", workspaceId: null }),
  beforeEach: () => {
    openTab.mockClear();
  },
});

/** Where an element's words are, and how large. */
const looks = (element: HTMLElement) => ({
  top: element.getBoundingClientRect().top,
  paddingTop: getComputedStyle(element).paddingTop,
  fontSize: getComputedStyle(element).fontSize,
});

const typed = async (canvas: ReturnType<typeof within>, text: string) =>
  userEvent.type(canvas.getByRole("textbox", { name: "Search in Code" }), text);

/** Nothing chosen: no files to search. */
export const Nowhere = meta.story({
  ...at(nowhere),
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/Choose a Workspace or a Project/)).toBeVisible();
  },
});

/** Before typing: the panel says what it looks through, and both switches are off. */
export const BeforeTyping = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/^Finds text in every file/)).toBeVisible();
    for (const name of ["Match capitals", "Whole words"]) {
      await expect(canvas.getByRole("button", { name })).toHaveAttribute("aria-pressed", "false");
    }
  },
});

/** Results in three files. A click opens a line in a preview tab, a double-click keeps it; Markdown shows its source. */
export const InThreeFiles = meta.story({
  beforeEach: seeded((queryClient) => seedFound(queryClient, checkout, "loom", foundLoom)),
  play: async ({ canvas }) => {
    await typed(canvas, "loom");
    await expect(await canvas.findByText("3 lines in 3 files")).toBeVisible();
    const line = canvas.getByRole("button", { name: /^Line 150/ });
    await expect(within(line).getByText("loom")).toBeVisible();
    await userEvent.click(line);
    await expect(openTab).toHaveBeenLastCalledWith({ kind: "file", path: longFile, preview: true });
    await userEvent.dblClick(line);
    await expect(openTab).toHaveBeenLastCalledWith({ kind: "file", path: longFile });
    await userEvent.click(canvas.getByRole("button", { name: /^Line 1 # loom/ }));
    await expect(openTab).toHaveBeenLastCalledWith({
      kind: "markdown",
      path: "README.md",
      view: "source",
      preview: true,
    });
  },
});

/** A file folds its lines away, and its count stays. */
export const AFileFolded = InThreeFiles.extend({
  play: async ({ canvas }) => {
    await typed(canvas, "loom");
    const file = await canvas.findByRole("button", { name: /^steps\.ts/ });
    await expect(file).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(file);
    await expect(file).toHaveAttribute("aria-expanded", "false");
    await expect(canvas.queryByRole("button", { name: /^Line 150/ })).toBeNull();
    await expect(canvas.getByRole("button", { name: /^Line 2/ })).toBeVisible();
  },
});

/** The two switches, on: each asks again. */
export const WithBothSwitches = meta.story({
  beforeEach: seeded((queryClient) => {
    seedFound(queryClient, checkout, "loom", foundLoom);
    seedFound(queryClient, checkout, "loom", foundLoom, { matchCapitals: true });
    seedFound(
      queryClient,
      checkout,
      "loom",
      foundIn("loom", { "package.json": { 2: '"name": "loom",' } }),
      { matchCapitals: true, wholeWords: true },
    );
  }),
  play: async ({ canvas }) => {
    await typed(canvas, "loom");
    await canvas.findByText("3 lines in 3 files");
    for (const name of ["Match capitals", "Whole words"]) {
      await userEvent.click(canvas.getByRole("button", { name }));
      await expect(canvas.getByRole("button", { name })).toHaveAttribute("aria-pressed", "true");
    }
    await expect(await canvas.findByText("1 line in 1 file")).toBeVisible();
  },
});

/** A match far into its line: the row starts shortly before it, so it shows. */
export const AMatchFarIntoItsLine = meta.story({
  beforeEach: seeded((queryClient) =>
    seedFound(
      queryClient,
      checkout,
      "loom",
      foundIn("loom", {
        // As the server cuts `if (window.location.hostname.endsWith(".example.com")) return hosted("loom");`.
        "apps/web/src/hosts.ts": {
          12: 'export const loom = "loom";',
          140: '…n hosted("loom");',
        },
      }),
    ),
  ),
  play: async ({ canvas }) => {
    await typed(canvas, "loom");
    const line = await canvas.findByRole("button", { name: /^Line 140/ });
    const match = within(line).getByText("loom");
    await expect(match.getBoundingClientRect().right).toBeLessThan(
      line.getBoundingClientRect().right,
    );
  },
});

/** Nothing in the files holds the text. What says so takes the hint's place. */
export const NothingFound = meta.story({
  beforeEach: seeded((queryClient) =>
    seedFound(queryClient, checkout, "warp", foundIn("warp", {})),
  ),
  play: async ({ canvas }) => {
    const hint = looks(canvas.getByText(/^Finds text in every file/));
    await typed(canvas, "warp");
    const nothing = await canvas.findByText("Nothing found.");
    await expect(nothing).toBeVisible();
    await expect(looks(nothing)).toEqual(hint);
  },
});

/** A search that runs, after one that found nothing: that no longer stands, and after about 3 s words say what is happening. */
export const Searching = NothingFound.extend({
  beforeEach: seeded((queryClient) => seedSearching(queryClient, checkout, "warps")),
  play: async ({ canvas }) => {
    await typed(canvas, "warp");
    await canvas.findByText("Nothing found.");
    await typed(canvas, "s");
    await expect(canvas.queryByText("Nothing found.")).toBeNull();
    await expect(await canvas.findByText("Searching…")).toBeVisible();
  },
});

/** A search that runs, after one that found lines: they stay until it ends, without their count. */
export const SearchingOn = InThreeFiles.extend({
  beforeEach: seeded((queryClient) => {
    // Its words take two lines, whose room the list keeps.
    seedFound(queryClient, checkout, "loom", { ...foundLoom, stopped: true });
    seedSearching(queryClient, checkout, "looms");
  }),
  play: async ({ canvas }) => {
    await typed(canvas, "loom");
    await canvas.findByText(/^Stopped after 3 lines/);
    const list = canvas.getByRole("list", { name: "Results" });
    const { top } = list.getBoundingClientRect();
    await typed(canvas, "s");
    await expect(canvas.getByText(/^Stopped after/)).not.toBeVisible();
    await expect(list).toBeVisible();
    await expect(list.getBoundingClientRect().top).toBe(top);
    await expect(await canvas.findByText("Searching…")).toBeVisible();
    await expect(list).toBeVisible();
    await expect(list.getBoundingClientRect().top).toBe(top);
  },
});

/** The field emptied and filled anew: the lines of the text before don't come back. */
export const FromTheStartAgain = InThreeFiles.extend({
  beforeEach: seeded((queryClient) => seedSearching(queryClient, checkout, "warp")),
  play: async ({ canvas }) => {
    await typed(canvas, "loom");
    await canvas.findByText("3 lines in 3 files");
    await userEvent.clear(canvas.getByRole("textbox", { name: "Search in Code" }));
    await expect(await canvas.findByText(/^Finds text in every file/)).toBeVisible();
    await typed(canvas, "warp");
    await expect(await canvas.findByText("Searching…")).toBeVisible();
    await expect(canvas.queryByRole("list", { name: "Results" })).toBeNull();
  },
});

/** Too many: the search stopped, and says after how many lines. */
export const TooMany = meta.story({
  beforeEach: seeded((queryClient) => {
    const lines = Array.from({ length: 250 }, (_, i) => [i + 1, `const count${i} = ${i};`]);
    const files = [1, 2, 3, 4].map((n) => [
      `apps/web/src/counters/count-${n}.ts`,
      Object.fromEntries(lines) as Record<number, string>,
    ]);
    seedFound(queryClient, checkout, "c", foundIn("c", Object.fromEntries(files), true));
  }),
  play: async ({ canvas }) => {
    await typed(canvas, "c");
    await waitFor(() =>
      expect(canvas.getByRole("status")).toHaveTextContent("Stopped after 1,000 lines."),
    );
  },
});
