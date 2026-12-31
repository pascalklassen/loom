import { expect, screen, waitFor, within } from "storybook/test";
import { caretAfter, wroteToClipboard } from "../../.storybook/link-story.ts";
import {
  serverOf,
  textOf,
  writingOn,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { code, docOf, heading, line, pageIds, samplePage } from "./page-samples.ts";

// Diagrams in a Page's text: code in "Mermaid" that shows what it draws, and its lines
// while the caret is in them.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage(pageIds.plan, "When to water", 50);
const phone = { viewport: { value: "phone" } };
const writing = (...blocks: Parameters<typeof docOf>) => writingOn(page, docOf(...blocks));
const diagram = (...lines: string[]) => code("mermaid", ...lines);

const watering = [
  "flowchart LR",
  "  look[Look at the beds] --> dry{Is the soil dry?}",
  "  dry -->|yes| water[Water early]",
  "  dry -->|no| wait[Wait a day]",
  "  wait --> look",
];
const read = [
  heading(1, "Every morning"),
  line("In summer, before breakfast:"),
  diagram(...watering),
  line("In winter once a week is enough."),
];

const drawn = async (canvas: Canvas, count = 1) => {
  const text = await textOf(canvas);
  await waitFor(() => expect(text.querySelectorAll(".diagram svg")).toHaveLength(count), {
    timeout: 5000,
  });
  return [...text.querySelectorAll(".diagram svg")];
};
const lines = async (canvas: Canvas) => (await textOf(canvas)).querySelector("pre")!;
const typed = (loaded: Loaded) =>
  serverOf(loaded, page.id).doc.children.map(({ textContent }) => textContent);
const says = async (canvas: Canvas) => within(await textOf(canvas)).getByRole("status").textContent;

/** Only what it draws shows, in the letters and colours of the Page. */
export const InAText = meta.story({
  ...writing(...read),
  play: async ({ canvas }) => {
    const [flow] = await drawn(canvas);
    await expect(flow!).toHaveAccessibleName("Diagram");
    await expect(within(flow! as HTMLElement).getByText("Is the soil dry?")).toBeVisible();
    await expect(await lines(canvas)).not.toBeVisible();
  },
});

/** Where it is narrow, what goes from left to right may go down instead. */
export const OnAPhone = meta.story({
  ...writing(...read),
  globals: phone,
  play: async ({ canvas }) => {
    await drawn(canvas);
    const text = await textOf(canvas);
    await expect(text.scrollWidth).toBe(text.clientWidth);
  },
});

/** Of each kind the colours are the Page's: steps and who does them. */
export const StepsAndMessages = meta.story({
  ...writing(
    diagram(
      "sequenceDiagram",
      "  Ada->>Shed: Is there compost?",
      "  Shed-->>Ada: Two bags",
      "  Note over Ada: Buy three",
    ),
    diagram("stateDiagram-v2", "  [*] --> Seed", "  Seed --> Plant: water", "  Plant --> [*]"),
  ),
  play: async ({ canvas }) => {
    await drawn(canvas, 2);
  },
});

/** The same of what happens when. */
export const TimesAndDates = meta.story({
  ...writing(
    diagram(
      "gantt",
      "  dateFormat YYYY-MM-DD",
      "  axisFormat %d",
      "  section Beds",
      "  Dig :done, a, 2026-03-02, 3d",
      "  Sow :active, b, after a, 4d",
      "  Fence :crit, c, after a, 2d",
      "  Water :d, after b, 7d",
    ),
    diagram("timeline", "  March : Dig : Sow peas", "  May : Sow beans", "  July : Harvest"),
  ),
  play: async ({ canvas }) => {
    await drawn(canvas, 2);
  },
});

/** On a phone the days don't run into each other: it scrolls by itself. */
export const DatesOnAPhone = meta.story({
  ...writing(
    diagram(
      "gantt",
      "  dateFormat YYYY-MM-DD",
      "  axisFormat %d",
      "  Dig :a, 2026-03-02, 3d",
      "  Sow :b, after a, 11d",
    ),
  ),
  globals: phone,
  play: async ({ canvas }) => {
    const [dates] = await drawn(canvas);
    const box = dates!.parentElement!;
    await expect(box.scrollWidth).toBeGreaterThan(box.clientWidth);
    const text = await textOf(canvas);
    await expect(text.scrollWidth).toBe(text.clientWidth);
  },
});

/** The same of the parts of a whole, and of what belongs to what. */
export const PartsOfAWhole = meta.story({
  ...writing(
    diagram(
      "mindmap",
      "  Garden",
      "    Beds",
      "      Beans",
      "      Peas",
      "    Shed",
      "    Fence",
    ),
    diagram("pie title Beds", '  "Beans": 4', '  "Peas": 3', '  "Kale": 2', '  "Herbs": 1'),
  ),
  play: async ({ canvas }) => {
    await drawn(canvas, 2);
  },
});

/** The same of what is counted, and of the branches of a repository. */
export const CountsAndBranches = meta.story({
  ...writing(
    diagram("gitGraph", "  commit", "  branch trial", "  commit", "  checkout main", "  commit"),
    diagram(
      "xychart-beta",
      '  x-axis ["May", "June", "July"]',
      "  bar [2, 5, 9]",
      "  line [1, 4, 8]",
    ),
  ),
  play: async ({ canvas }) => {
    await drawn(canvas, 2);
  },
});

/** Its buttons share a line, also with longer words. */
export const OnAPhoneInGerman = meta.story({
  ...writing(...read),
  globals: { ...phone, language: "de-DE" },
  play: async ({ canvas }) => {
    const [flow] = await drawn(canvas);
    await expect(flow!).toHaveAccessibleName("Diagramm");
    const [edit, copy] = ["Bearbeiten", "Kopieren"].map((name) =>
      canvas.getByRole("button", { name }).getBoundingClientRect(),
    );
    await expect(edit!.top).toBe(copy!.top);
  },
});

/** A press on it brings the caret to its code, and what is typed is drawn beside it. */
export const Changed = meta.story({
  ...writing(...read),
  play: async ({ canvas, loaded, userEvent }) => {
    const [flow] = await drawn(canvas);
    await userEvent.click(flow!);
    await waitFor(async () => expect(await lines(canvas)).toBeVisible());
    await userEvent.keyboard("{Enter}water --> done[[Done]");
    await waitFor(() => expect(typed(loaded)[2]).toMatch(/water --> done\[Done\]$/));
    await waitFor(async () =>
      expect((await textOf(canvas)).querySelector(".diagram")).toHaveTextContent("Done"),
    );
    await expect(await lines(canvas)).toBeVisible();
  },
});

/** Its code goes again once the caret is elsewhere. */
export const Left = meta.story({
  ...writing(...read),
  play: async ({ canvas, userEvent }) => {
    await drawn(canvas);
    await userEvent.click(await canvas.findByRole("button", { name: "Edit" }));
    await waitFor(async () => expect(await lines(canvas)).toBeVisible());
    await expect(canvas.queryByRole("button", { name: "Edit" })).toBeNull();
    await userEvent.click(within(await textOf(canvas)).getByText(/^In winter/));
    await waitFor(async () => expect(await lines(canvas)).not.toBeVisible());
  },
});

/** The arrows go through it as through any other code. */
export const WithTheArrows = meta.story({
  ...writing(...read),
  play: async ({ canvas, userEvent }) => {
    await drawn(canvas);
    await caretAfter(canvas, "In summer, before breakfast:");
    await userEvent.keyboard("{ArrowDown}");
    await waitFor(async () => expect(await lines(canvas)).toBeVisible());
    await userEvent.keyboard("%% Mornings{Enter}");
    await waitFor(async () => expect(await lines(canvas)).toHaveTextContent(/^%% Mornings/));
    await caretAfter(canvas, "In summer, before breakfast:");
    await waitFor(async () => expect(await lines(canvas)).not.toBeVisible());
    await userEvent.keyboard("{ArrowRight}");
    await waitFor(async () => expect(await lines(canvas)).toBeVisible());
  },
});

/** Its code shows, with the words of the line that can't be read. */
export const CantBeDrawn = meta.story({
  ...writing(line("Not yet:"), diagram("flowchart LR", "  look --> dry", "  dry --> ")),
  play: async ({ canvas }) => {
    await waitFor(async () => expect(await says(canvas)).toBe("Loom can't read “dry -->” yet."), {
      timeout: 5000,
    });
    await expect(await lines(canvas)).toBeVisible();
  },
});

/** Once the line is whole, it is drawn. */
export const DrawnAgain = meta.story({
  ...writing(line("Not yet:"), diagram("flowchart LR", "  look --> ")),
  play: async ({ canvas, userEvent }) => {
    await waitFor(async () => expect(await says(canvas)).not.toBe(""), { timeout: 5000 });
    await caretAfter(canvas, "Not yet:");
    document.getSelection()!.selectAllChildren((await lines(canvas)).firstElementChild!);
    document.getSelection()!.collapseToEnd();
    await userEvent.keyboard("water");
    await drawn(canvas);
    await expect(await says(canvas)).toBe("");
  },
});

/** "/" finds it by what it is, and by what draws it. */
export const InTheList = meta.story({
  ...writing(line("So:")),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "So:");
    await userEvent.keyboard("{Enter}/mermaid");
    await expect(await screen.findByRole("option", { name: "Diagram" })).toBeVisible();
  },
});

/** "/" puts in a small one, whose code is ready to be changed. */
export const Added = meta.story({
  ...writing(line("So:")),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "So:");
    await userEvent.keyboard("{Enter}/diagram{Enter}");
    await waitFor(() => expect(typed(loaded)[1]).toBe("flowchart LR\n  A[Start] --> B[End]"));
    await drawn(canvas);
    await expect(await lines(canvas)).toBeVisible();
  },
});

/** Any code is one once its language is "Mermaid". */
export const FromCode = meta.story({
  ...writing(code(null, ...watering)),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Language: Plain text" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Mermaid" }));
    await drawn(canvas);
    const copy = await canvas.findByRole("button", { name: "Copy" });
    await expect(await wroteToClipboard(() => userEvent.click(copy))).toBe(watering.join("\n"));
  },
});

/** A link in it leads nowhere, and nothing in it is run or fetched. */
export const WithLinks = meta.story({
  ...writing(
    diagram(
      "flowchart LR",
      '  a["<img src=x onerror=alert(1)>Beds"] --> b[Shed]',
      '  click a "https://example.com/beds"',
      '  click b "/pages/x"',
    ),
  ),
  play: async ({ canvas }) => {
    const [flow] = await drawn(canvas);
    await expect(flow!.querySelector("a, img, image, script")).toBeNull();
    await expect(flow!.outerHTML).not.toContain("example.com");
  },
});

/** Locked, it is only read: nothing in it opens the code, which can still be copied. */
export const OnlyToRead = meta.story({
  ...writingOn({ ...page, locked: true }, docOf(...read)),
  play: async ({ canvas, userEvent }) => {
    await waitFor(() => expect(document.querySelectorAll(".diagram svg")).toHaveLength(1), {
      timeout: 5000,
    });
    await expect(canvas.queryByRole("button", { name: "Edit" })).toBeNull();
    await userEvent.click(document.querySelector(".diagram svg")!);
    await expect(document.querySelector(".page-text pre")).not.toBeVisible();
  },
});
