import { pageFormat } from "@loom/pages";
import { applyTheme } from "@loom/ui/lib/document-theme";
import { loomTheme, resolveTheme } from "@loom/ui/lib/theme";
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { expect, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { seedSidebar } from "../../.storybook/sidebar-data.ts";
import { seedQueryError } from "../../.storybook/story-data.ts";
import type { PageCover, PageStyle } from "@loom/contract";
import { sampleSessions } from "../chats/chat-samples.ts";
import { versionQuery, versionsQuery } from "./history-query.ts";
import { seedHistory, type SampleVersion } from "./history-samples.ts";
import {
  callout,
  checklist,
  code,
  docOf,
  heading,
  line,
  longText,
  pageIds,
  samplePage,
  SamplePageServer,
  type SamplePageServers,
  table,
} from "./page-samples.ts";
import { pagesQuery } from "./pages-query.ts";

// A Page's history, from its "…": the list beside it, and an old Version in its
// place. The day is Tuesday, 15 December 2026.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

type Loaded = Record<string, unknown>;
type Canvas = ReturnType<typeof within>;
type User = { click: (element: Element) => Promise<void> };

const at = (month: number, day: number, hour: number, minute = 0) =>
  new Date(2026, month - 1, day, hour, minute);
const by = {
  claude: { kind: "session", sessionId: sampleSessions[0]!.id },
  loom: { kind: "loom" },
} as const;

const first = docOf(
  line("What the garden needs before the frost."),
  heading(1, "Beds"),
  line("Beans go along the fence, peas behind them."),
  checklist(["Turn the compost", false], ["Order seeds", false]),
);
const cut = docOf(
  line("What the garden needs before the frost."),
  heading(1, "Beds"),
  line("Beans go along the south fence, corn behind them."),
  checklist(["Turn the compost", false], ["Mend the gate", false], ["Order seeds", false]),
);
const planned = docOf(
  line("What the garden needs before the frost."),
  heading(1, "Beds"),
  line("Beans go along the south fence, corn behind them."),
  line("The corner by the shed stays as it is: the hedgehog sleeps there."),
  heading(1, "Tools"),
  checklist(["Mend the gate", true], ["Order seeds", false]),
);
const titled = { first: "Garden", now: "The garden in winter" };

const week: SampleVersion[] = [
  { at: at(12, 9, 18, 40), content: { title: titled.first, doc: first } },
  { at: at(12, 11, 9, 5), content: { title: titled.first, doc: cut } },
  { at: at(12, 14, 16, 10), by: by.claude, content: { title: titled.first, doc: planned } },
  {
    at: at(12, 14, 16, 12),
    by: by.loom,
    reason: { type: "did", what: "Moved to In progress" },
    content: { title: titled.first, doc: planned },
  },
  { at: at(12, 14, 21, 30), content: { title: titled.now, doc: planned } },
  { at: at(12, 15, 8, 15), content: { title: titled.now, doc: planned } },
];
const old: SampleVersion[] = [
  { at: at(8, 30, 20, 15), content: { title: "", doc: docOf(line("")) } },
  { at: at(10, 4, 11, 20), content: { title: titled.first, doc: first } },
  { at: at(11, 2, 17, 45), by: by.claude, content: { title: titled.first, doc: cut } },
  ...week.slice(3),
];

const garden = samplePage(pageIds.plan, titled.now, 225);

/**
 * The story at a Page with this history, whose last Version is what it says;
 * `then` changes what the server answered.
 */
function withHistory(
  history: SampleVersion[],
  address = "",
  then?: (queryClient: QueryClient) => void,
) {
  const page = garden;
  const now = history.at(-1)!.content;
  return {
    ...appAt(`/pages/${page.id}${address}`),
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      const server = new SamplePageServer(now.title, now.doc);
      (loaded.pageServers as SamplePageServers).put(page.id, server);
      return seeded((queryClient: QueryClient) => {
        const undo = seedSidebar(queryClient);
        queryClient.setQueryData(pagesQuery.queryKey, [
          { ...page, title: now.title, icon: now.icon ?? null },
        ]);
        seedHistory(queryClient, page, server, history);
        then?.(queryClient);
        return undo;
      })({ loaded });
    },
  };
}

// The top bar is the first: the history has a header of its own.
const menu = (canvas: Canvas) =>
  within(canvas.getAllByRole("banner")[0]!).findByRole("button", { name: /^More for/ });
async function openHistory(canvas: Canvas, userEvent: User): Promise<HTMLElement> {
  await canvas.findByRole("textbox", { name: "Text" });
  await userEvent.click(await menu(canvas));
  await userEvent.click(await within(document.body).findByRole("menuitem", { name: "History" }));
  return canvas.findByRole("complementary", { name: "History" });
}
const rows = (list: HTMLElement) =>
  within(list)
    .getAllByRole("region")
    .map((day) => [
      within(day).getByRole("heading").textContent,
      ...within(day)
        .getAllByRole("listitem")
        .map((row) => row.innerText.replaceAll(/\s+/g, " ")),
    ]);
const choose = async (list: HTMLElement, name: RegExp, userEvent: User) =>
  userEvent.click(within(list).getByRole("button", { name }));
const oldVersion = (canvas: Canvas) => canvas.findByRole("region", { name: "An old Version" });
/** The words with this change, a piece for each place. */
const changed = (version: HTMLElement, tag: "ins" | "del") =>
  [...version.querySelectorAll(tag)].map((each) => each.textContent);

/** A week of it: by day, with who made each Version and why. The keyboard is in the list. */
export const AWeek = meta.story({
  ...withHistory(week),
  play: async ({ canvas, userEvent }) => {
    const list = await openHistory(canvas, userEvent);
    await waitFor(() => expect(document.activeElement).toHaveTextContent("as it is now"));
    await expect(rows(list)).toEqual([
      ["Today", "08:15 You, as it is now"],
      [
        "Yesterday",
        "21:30 You",
        "16:12 Loom Moved to In progress",
        `16:10 Claude ${sampleSessions[0]!.title}`,
      ],
      ["Fri, 11 Dec", "09:05 You"],
      ["Wed, 9 Dec", "18:40 You"],
    ]);
    // The Page is still there to write in.
    await expect(canvas.getByRole("textbox", { name: "Text" })).toBeVisible();
    await expect(Math.round(list.getBoundingClientRect().width)).toBeLessThanOrEqual(400);
  },
});

/** The turns of a chat: one Version each, also when the person typed meanwhile; its name leads there. */
const turns = withHistory([
  ...week.slice(0, 2),
  { at: at(12, 14, 16, 10), by: by.claude, content: { title: titled.first, doc: planned } },
  {
    at: at(12, 15, 9, 20),
    by: by.claude,
    reason: { type: "together" },
    content: { title: titled.now, doc: planned },
  },
]);
export const TurnsOfAChat = meta.story({
  ...turns,
  play: async ({ canvas, userEvent }) => {
    const [chat] = sampleSessions;
    const list = await openHistory(canvas, userEvent);
    await expect(rows(list).slice(0, 2)).toEqual([
      ["Today", `09:20 Claude and you, as it is now ${chat!.title}`],
      ["Yesterday", `16:10 Claude ${chat!.title}`],
    ]);
    const [chatName] = within(list).getAllByRole("link", { name: chat!.title });
    await expect(chatName).toHaveAttribute(
      "href",
      `/projects/${chat!.projectId}/chats/${chat!.id}`,
    );
    // The rest of the row chooses the Version, right beside the chat's name.
    const row = chatName!.closest("li")!.getBoundingClientRect();
    const beside = document.elementFromPoint(row.left + 20, row.bottom - 8);
    await expect(beside).toBe(within(list).getByRole("button", { name: /09:20/ }));
    await choose(list, /09:20/, userEvent);
    await expect(await oldVersion(canvas)).toHaveTextContent("Today, 09:20, by Claude and you");
  },
});

/** An Undo in a chat is the person's, and says whose changes it took back; so is a Redo. */
export const AnUndoneTurn = meta.story({
  ...withHistory([
    ...week.slice(0, 2),
    { at: at(12, 14, 16, 10), by: by.claude, content: { title: titled.first, doc: planned } },
    ...[false, true].map((again) => ({
      at: at(12, 14, 16, again ? 24 : 20),
      reason: { type: "undid", sessionId: sampleSessions[0]!.id, again } as const,
      content: { title: titled.first, doc: again ? planned : cut },
    })),
  ]),
  play: async ({ canvas, userEvent }) => {
    const [chat] = sampleSessions;
    const list = await openHistory(canvas, userEvent);
    await expect(rows(list)[0]).toEqual([
      "Yesterday",
      `16:24 You, as it is now Did Claude's changes again ${chat!.title}`,
      `16:20 You Undid Claude's changes ${chat!.title}`,
      `16:10 Claude ${chat!.title}`,
    ]);
    await choose(list, /16:20/, userEvent);
    const version = await oldVersion(canvas);
    await expect(await within(version).findByText("Tools")).toBeVisible();
    await expect(changed(version, "del")).toContain("Tools");
  },
});

/** A chat's turns on a phone. */
export const TurnsOfAChatOnAPhone = meta.story({
  ...turns,
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas, userEvent }) => {
    const list = await openHistory(canvas, userEvent);
    const [chatName] = within(list).getAllByRole("link", { name: sampleSessions[0]!.title });
    await expect(chatName!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  },
});

/** A Page only just begun: the one Version is what it says now. */
export const OnlyTheFirstVersion = meta.story({
  ...withHistory([
    { at: at(12, 15, 11, 58), content: { title: titled.first, doc: docOf(line("Beans")) } },
  ]),
  play: async ({ canvas, userEvent }) => {
    const list = await openHistory(canvas, userEvent);
    await expect(rows(list)).toEqual([["Today", "11:58 You, as it is now"]]);
    // Nothing was before it, so nothing in it is marked, and there is nowhere to go back to.
    await choose(list, /as it is now/, userEvent);
    const version = await oldVersion(canvas);
    await expect(await within(version).findByText("Beans")).toBeVisible();
    await expect(changed(version, "ins")).toEqual([]);
    await expect(within(version).queryByRole("button", { name: /Restore/ })).toBeNull();
  },
});

/** Older than 30 days, one Version a day is left, each by its day. */
export const OlderThanThirtyDays = meta.story({
  ...withHistory(old),
  play: async ({ canvas, userEvent }) => {
    const list = await openHistory(canvas, userEvent);
    await expect(rows(list).at(-1)).toEqual([
      "Older, one a day",
      `Mon, 2 Nov Claude ${sampleSessions[0]!.title}`,
      "Sun, 4 Oct You",
      "Sun, 30 Aug You",
    ]);
  },
});

/** A Version in the Page's place: what it added and removed is marked, in words and in blocks. */
export const AVersionWithItsChanges = meta.story({
  ...withHistory(week),
  play: async ({ canvas, userEvent }) => {
    const list = await openHistory(canvas, userEvent);
    await choose(list, /16:10/, userEvent);
    const version = await oldVersion(canvas);
    await expect(await within(version).findByText(/hedgehog/)).toBeVisible();
    await expect(version).toHaveTextContent("Yesterday, 16:10, by Claude");
    await expect(changed(version, "ins")).toEqual([
      "The corner by the shed stays as it is: the hedgehog sleeps there.",
      "Tools",
      "Mend the gate",
    ]);
    await expect(changed(version, "del")).toEqual(["Turn the compost", "Mend the gate"]);
    await choose(list, /11 Dec|09:05/, userEvent);
    await waitFor(async () =>
      expect(changed(await oldVersion(canvas), "ins")).toEqual(["south ", "corn", "Mend the gate"]),
    );
    await expect(changed(await oldVersion(canvas), "del")).toEqual(["peas"]);
  },
});

/** What changed in a diagram is marked in its code; drawn, both at once would be neither. */
export const AVersionWithAChangedDiagram = meta.story({
  ...withHistory([
    {
      at: at(12, 14, 8, 0),
      content: { title: titled.first, doc: docOf(code("mermaid", "flowchart LR", "  a --> b")) },
    },
    {
      at: at(12, 15, 9, 0),
      content: {
        title: titled.first,
        doc: docOf(
          code("mermaid", "flowchart LR", "  a --> c"),
          line("And new:"),
          code("mermaid", "flowchart LR", "  new --> one"),
        ),
      },
    },
  ]),
  play: async ({ canvas, userEvent }) => {
    const list = await openHistory(canvas, userEvent);
    await choose(list, /09:00/, userEvent);
    const version = await oldVersion(canvas);
    await waitFor(() => expect(version.querySelectorAll(".diagram svg")).toHaveLength(1), {
      timeout: 5000,
    });
    const [altered, added] = version.querySelectorAll("pre");
    await expect(altered!).toBeVisible();
    await expect(changed(altered!, "del")).toEqual(["b"]);
    await expect(added!).not.toBeVisible();
  },
});

const water = "Water early, before the sun is on the beds.";
const beds = [
  ["Bed", "Sown"],
  ["Beans", "In May"],
  ["Peas", "In March"],
];
const sowing = (icon: string, bedRows: string[][], count: number) =>
  docOf(
    line("What goes where in the garden."),
    callout(icon, water),
    code("typescript", `const beans = sow(${count});\nwater(beans, "early");`),
    table(...bedRows),
    line("Seeds are in the shed."),
  );
const blocks: SampleVersion[] = [
  { at: at(12, 9, 9, 5), content: { title: titled.first, doc: sowing("💡", beds, 2) } },
  {
    at: at(12, 10, 9, 5),
    content: {
      title: titled.first,
      doc: sowing("🌱", [...beds.slice(0, 2), ["Corn", "In April"], beds[2]!], 4),
    },
  },
  {
    at: at(12, 11, 9, 5),
    content: {
      title: titled.first,
      doc: sowing(
        "🌱",
        [
          ["Bed", "Sown", "Fed"],
          ["Beans", "In May", "Never"],
          ["Corn", "In April", "Once"],
          ["Peas", "In March", "Twice"],
        ],
        4,
      ),
    },
  },
  { at: at(12, 14, 9, 5), content: { title: titled.first, doc: docOf(line("All is sown.")) } },
];

/** The code has its colours, struck words too. */
const isColoured = (version: HTMLElement, words: string) =>
  waitFor(() => {
    const [found] = within(version).getAllByText(
      (_, each) => each?.closest("pre") !== null && each?.textContent === words,
    );
    const text = document.createTreeWalker(found!, NodeFilter.SHOW_TEXT).nextNode()!;
    expect(text.parentElement!.style.getPropertyValue("--shiki-light")).not.toBe("");
  });
/** What a thing is filled with, seen through what has no fill of its own. */
function fillOf(element: Element): string {
  const { backgroundColor } = getComputedStyle(element);
  return backgroundColor === "rgba(0, 0, 0, 0)" ? fillOf(element.parentElement!) : backgroundColor;
}

/** A callout, code and a table are read there, not changed; a new row has its edge beside the table. */
export const ARowMoreAndOtherBlocks = meta.story({
  ...withHistory(blocks, "?history=2"),
  play: async ({ canvas }) => {
    const version = await oldVersion(canvas);
    await isColoured(version, "const");
    await isColoured(version, "4");
    await expect(changed(version, "ins")).toEqual([water, "4", "Corn", "In April"]);
    await expect(version).toHaveTextContent("🌱");
    await expect(version).toHaveTextContent("TypeScript");
    const text = within(version).getByRole("document", { name: "Text" });
    await expect(
      within(text)
        .getAllByRole("button")
        .map((each) => each.textContent),
    ).toEqual(["Copy"]);
    // Its edge is 11 px before it, and what scrolls the table shows that much.
    const row = within(text).getByRole("row", { name: /Corn/ });
    const box = row.closest(".table-scroll")!.getBoundingClientRect();
    await expect(box.left).toBeLessThanOrEqual(row.getBoundingClientRect().left - 11);
    const grid = within(text).getByRole("table").getBoundingClientRect();
    await expect(grid.left).toBe(
      within(text)
        .getByText(/^What goes/)
        .getBoundingClientRect().left,
    );
  },
});

/** An old Version of a Page with "Full width" has all the room beside the list too. */
export const OfAWidePage = meta.story({
  ...withHistory(blocks, "?history=2", (queryClient) => {
    queryClient.setQueryData(pagesQuery.queryKey, (pages) =>
      pages?.map((page) => (page.id === garden.id ? { ...page, wide: true } : page)),
    );
  }),
  globals: { viewport: { value: "wide" } },
  play: async ({ canvas }) => {
    const version = await oldVersion(canvas);
    const text = within(version).getByRole("document", { name: "Text" });
    await expect(text.getBoundingClientRect().width).toBeGreaterThan(43 * 16);
  },
});

/** A new column keeps its fill and its edge within its own cells. */
export const AColumnMore = meta.story({
  ...withHistory(blocks, "?history=3"),
  play: async ({ canvas }) => {
    const version = await oldVersion(canvas);
    await isColoured(version, "const");
    await expect(changed(version, "ins")).toEqual(["Fed", "Never", "Once", "Twice"]);
    for (const cell of version.querySelectorAll(":is(th, td)[data-change]")) {
      await expect(getComputedStyle(cell).boxShadow).toMatch(
        /^[^,]*\([^)]*\) 3px 0px 0px 0px inset$/,
      );
    }
  },
});

/** Blocks that are gone are filled whole, with a table's headings. */
export const EveryBlockGone = meta.story({
  ...withHistory(blocks, "?history=4"),
  play: async ({ canvas }) => {
    const version = await oldVersion(canvas);
    await isColoured(version, "const");
    const fill = fillOf(within(version).getByRole("cell", { name: "Beans" }));
    await expect(fillOf(version.querySelector("pre")!)).toBe(fill);
    await expect(fillOf(within(version).getByRole("columnheader", { name: "Bed" }))).toBe(fill);
  },
});

/** The title is compared too. */
export const AChangedTitle = meta.story({
  ...withHistory(week, "?history=5"),
  play: async ({ canvas }) => {
    const version = await oldVersion(canvas);
    const title = await within(version).findByRole("heading", { level: 1 });
    await expect(changed(title, "del")).toEqual(["Garden"]);
    await expect(changed(title, "ins")).toEqual(["The garden in winter"]);
    // Title and text are in a theme's font for Pages, as the Page itself is.
    applyTheme(resolveTheme({ fonts: { page: "Literata" } }));
    for (const part of [title, within(version).getByRole("document", { name: "Text" })]) {
      await expect(getComputedStyle(part).fontFamily).toMatch(/^"Literata Variable"/);
    }
    applyTheme(loomTheme);
  },
});

const potted: SampleVersion[] = [
  { at: at(12, 9, 18, 40), content: { title: titled.now, icon: null, doc: first } },
  { at: at(12, 11, 9, 5), content: { title: titled.now, icon: "🌱", doc: first } },
  { at: at(12, 14, 21, 30), content: { title: titled.now, icon: "🥕", doc: first } },
];

/** The icon is compared too. */
export const AChangedIcon = meta.story({
  ...withHistory(potted, "?history=3"),
  play: async ({ canvas }) => {
    const version = await oldVersion(canvas);
    await within(version).findByText("🥕");
    await expect([changed(version, "del"), changed(version, "ins")]).toEqual([["🌱"], ["🥕"]]);
  },
});

/** The first icon a Page got: there was none to strike through. It comes back with its Version. */
export const TheFirstIcon = meta.story({
  ...withHistory(potted, "?history=2"),
  play: async ({ canvas, userEvent }) => {
    const version = await oldVersion(canvas);
    await within(version).findByText("🌱");
    await expect([changed(version, "del"), changed(version, "ins")]).toEqual([[], ["🌱"]]);
    await userEvent.click(within(version).getByRole("button", { name: "Restore this Version" }));
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: "Change the icon" })).toHaveTextContent("🌱"),
    );
  },
});

const inColours = (...colours: [string, string]): PageCover => ({
  of: { type: "gradient", colours, angle: 120 },
  height: "low",
  at: 50,
});
const covered: SampleVersion[] = [
  { at: at(12, 9, 18, 40), content: { title: titled.now, doc: first } },
  ...[inColours("#d9dee3", "#a9b4bf"), inColours("#2b2d42", "#8d6b94")].map((cover, index) => ({
    at: at(12, 11 + index, 9, 5),
    content: { title: titled.now, doc: first, style: { cover } },
  })),
  { at: at(12, 14, 21, 30), content: { title: titled.now, doc: first } },
];

/** It has the cover it had, and shows the one before. */
export const AChangedCover = meta.story({
  ...withHistory(covered, "?history=3"),
  play: async ({ canvas }) => {
    const version = within(await oldVersion(canvas));
    await expect(await version.findByRole("img", { name: "Cover" })).toBeVisible();
    await expect(version.getByText(/changed the cover/)).toBeVisible();
    await expect(version.getByRole("img", { name: "A gradient" })).toBeVisible();
  },
});

/** The Version that took it away has none, and shows what it was. */
export const ACoverRemoved = meta.story({
  ...withHistory(covered, "?history=4"),
  play: async ({ canvas }) => {
    const version = within(await oldVersion(canvas));
    await expect(await version.findByText(/removed the cover/)).toBeVisible();
    await expect(version.queryByRole("img", { name: "Cover" })).toBeNull();
  },
});

const toned = (main: string): PageStyle => ({ colour: { main, tint: "soft" } });
const styledSince: SampleVersion[] = [
  { at: at(12, 9, 18, 40), content: { title: titled.now, doc: first, style: toned("#3d7ea6") } },
  {
    at: at(12, 11, 9, 5),
    content: {
      title: titled.now,
      doc: first,
      style: { ...toned("#a8573f"), letters: { font: "serif", size: "normal" } },
    },
  },
];

/** It is drawn as it looked, and says in words what of that was new. */
export const AChangedStyle = meta.story({
  ...withHistory(styledSince, "?history=2"),
  play: async ({ canvas }) => {
    const version = within(await oldVersion(canvas));
    const said = (await version.findByText(/changed the style/)).parentElement!;
    await expect(said).toHaveTextContent(/Color:\s*#3d7ea6, soft tint\s*#a8573f, soft tint/);
    await expect(said).toHaveTextContent(/Text:\s*serif/);
  },
});

const warning = {
  name: "Warning",
  colour: "#b3541e",
  fill: "soft",
  edge: "side",
  words: "theme",
} as const;
const aside = { ...warning, name: "Aside", colour: "quiet" } as const;
const looksSince: SampleVersion[] = [
  {
    at: at(12, 9, 18, 40),
    content: { title: titled.now, doc: first, style: { looks: [warning, aside] } },
  },
  {
    at: at(12, 11, 9, 5),
    content: {
      title: titled.now,
      doc: first,
      style: {
        pageTitle: { colour: "#b3541e", size: "huge", weight: "heavy", align: "center" },
        looks: [
          { ...warning, edge: "none" },
          aside,
          {
            ...warning,
            name: "Hero",
            edge: "none",
            gradient: { colours: ["#0f4a3c", "#2f7f79"], angle: 135 },
            corners: 24,
            shadow: "soft",
            size: "large",
          },
        ],
        dividers: { colour: "main", line: "dashed" },
        figures: {
          colour: "theme",
          standsOut: "Free",
          cards: true,
          each: [{ name: "Spent", colour: "main", fill: "full", edge: "none", words: "coloured" }],
        },
      },
    },
  },
];

/** Of the looks for single blocks only those are said that changed. */
export const AChangedLook = meta.story({
  ...withHistory(looksSince, "?history=2"),
  play: async ({ canvas }) => {
    const version = within(await oldVersion(canvas));
    const said = (await version.findByText(/changed the style/)).parentElement!;
    await expect(said).toHaveTextContent(
      /Looks:\s*Warning \(#b3541e, soft fill, thick line at the side\)\s*Warning \(#b3541e, soft fill\)/,
    );
    await expect(said).toHaveTextContent(
      /Hero \(.*gradient of #0f4a3c – #2f7f79, corners of 24 px, soft shadow, large\)/,
    );
    await expect(said).toHaveTextContent(/Title:\s*#b3541e, very large, heavy, in the middle/);
    await expect(said).not.toHaveTextContent("Aside");
    await expect(said).toHaveTextContent(/Dividers:\s*main color, dashed/);
    await expect(said).toHaveTextContent(
      /Figures:\s*Free stands out, each in a card of its own, Spent \(.*filled all over/,
    );
  },
});

/** Esc, Close, the menu and Back lead back to now, with the Page as it was left. */
export const BackToNow = meta.story({
  ...withHistory([
    ...week,
    { at: at(12, 15, 9, 10), content: { title: titled.now, doc: longText } },
  ]),
  play: async ({ canvas, userEvent, step }) => {
    const text = await canvas.findByRole("textbox", { name: "Text" });
    const main = canvas.getByRole("main");
    main.scrollTop = 900;
    await waitFor(() => expect(main.scrollTop).toBe(900));
    const gone = async () => {
      await waitFor(() => expect(canvas.queryByRole("complementary")).toBeNull());
      await expect(canvas.queryByRole("region", { name: "An old Version" })).toBeNull();
      await expect(canvas.getByRole("textbox", { name: "Text" })).toBe(text);
      await waitFor(() => expect(main.scrollTop).toBe(900));
      await expect(canvas.getByRole("button", { name: "Back" })).toBeDisabled();
    };
    await step("Esc, wherever the focus is", async () => {
      const list = await openHistory(canvas, userEvent);
      await choose(list, /21:30/, userEvent);
      await userEvent.click(await within(await oldVersion(canvas)).findByText(/hedgehog/));
      await userEvent.keyboard("{Escape}");
      await gone();
      await waitFor(async () => expect(await menu(canvas)).toHaveFocus());
    });
    await step("Close", async () => {
      const list = await openHistory(canvas, userEvent);
      await choose(list, /21:30/, userEvent);
      await choose(list, /16:10/, userEvent);
      await oldVersion(canvas);
      await userEvent.click(canvas.getByRole("button", { name: "Close the history" }));
      await gone();
    });
    await step("The entry that opened it", async () => {
      const list = await openHistory(canvas, userEvent);
      await choose(list, /21:30/, userEvent);
      await oldVersion(canvas);
      await userEvent.click(await menu(canvas));
      const close = { name: "Close the history" };
      await userEvent.click(await within(document.body).findByRole("menuitem", close));
      await gone();
    });
    await step("Back, one step at a time", async () => {
      const list = await openHistory(canvas, userEvent);
      await choose(list, /21:30/, userEvent);
      await oldVersion(canvas);
      await userEvent.click(canvas.getByRole("button", { name: "Back" }));
      await waitFor(() =>
        expect(canvas.queryByRole("region", { name: "An old Version" })).toBeNull(),
      );
      await expect(list).toBeVisible();
      await userEvent.click(canvas.getByRole("button", { name: "Back" }));
      await gone();
    });
  },
});

/** Restored: the Page says it again, and the history has a Version more on top. */
export const Restored = meta.story({
  ...withHistory(week),
  play: async ({ canvas, userEvent }) => {
    const list = await openHistory(canvas, userEvent);
    await choose(list, /09:05/, userEvent);
    const version = await oldVersion(canvas);
    await userEvent.click(
      await within(version).findByRole("button", { name: "Restore this Version" }),
    );
    await waitFor(() =>
      expect(canvas.queryByRole("region", { name: "An old Version" })).toBeNull(),
    );
    const text = canvas.getByRole("textbox", { name: "Text" });
    await waitFor(() => expect(text).toHaveTextContent("Turn the compost"));
    await expect(text).not.toHaveTextContent("hedgehog");
    await expect(canvas.getByRole("textbox", { name: "Page title" })).toHaveValue(titled.first);
    await waitFor(() =>
      expect(rows(list)[0]).toEqual([
        "Today",
        expect.stringMatching(/You, as it is now Restored Fri, 11 Dec, 09:05$/),
        "08:15 You",
      ]),
    );
    await waitFor(() => expect(document.activeElement).toHaveTextContent("as it is now"));
    // The colour of what just arrived is gone again, for the picture.
    await waitFor(() => expect(text.querySelector("[data-arrived]")).toBeNull());
  },
});

/** The server couldn't be asked for this. */
const notAnswered = (queryKey: QueryKey) => (queryClient: QueryClient) => {
  queryClient.removeQueries({ queryKey });
  seedQueryError(queryClient, queryKey, "Loom isn't running.");
};

/** The list couldn't be read. */
export const NotLoaded = meta.story({
  ...withHistory(week, "?history=all", notAnswered(versionsQuery(garden).queryKey)),
  play: async ({ canvas }) => {
    const list = await canvas.findByRole("complementary", { name: "History" });
    await expect(list).toHaveTextContent("Couldn't load the history: Loom isn't running.");
  },
});

/** A Version couldn't be read: there is nothing to restore, and the list and the way back stay. */
export const AVersionNotLoaded = meta.story({
  ...withHistory(week, "?history=3", notAnswered(versionQuery(garden, 3).queryKey)),
  play: async ({ canvas }) => {
    const version = await oldVersion(canvas);
    await expect(version).toHaveTextContent("Couldn't load this Version: Loom isn't running.");
    await expect(within(version).queryByRole("button", { name: /Restore/ })).toBeNull();
    await expect(within(version).getByRole("button", { name: "Back to now" })).toBeVisible();
    await expect(canvas.getByRole("complementary", { name: "History" })).toBeVisible();
  },
});

/** A newer Loom answers a window that hasn't been reloaded: it can't show the Version, nor go back to it. */
export const AVersionFromANewerLoom = meta.story({
  ...withHistory(week, "?history=3", (queryClient) => {
    queryClient.setQueryData(
      versionQuery(garden, 3).queryKey,
      (version) => version && { ...version, format: pageFormat + 1 },
    );
  }),
  play: async ({ canvas }) => {
    const version = await oldVersion(canvas);
    await expect(within(version).getByRole("alert")).toHaveTextContent(/A newer Loom/);
    await expect(within(version).getByRole("button", { name: "Reload" })).toBeVisible();
    await expect(within(version).queryByRole("button", { name: /Restore/ })).toBeNull();
  },
});

const phone = { viewport: { value: "phone" } };

/** On a phone the list covers the Page. */
export const TheListOnAPhone = meta.story({
  ...withHistory(week),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const list = await openHistory(canvas, userEvent);
    const box = list.getBoundingClientRect();
    await expect([box.left, box.width]).toEqual([0, 360]);
    const text = canvas.getByRole("textbox", { name: "Text" });
    await expect(text.closest("[inert]")).not.toBeNull();
    await waitFor(() => expect(document.activeElement).toHaveTextContent("as it is now"));
  },
});

/** The Version is the next step, and Back or "All Versions" leads to the list again. */
export const AVersionOnAPhone = meta.story({
  ...withHistory(week),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await choose(await openHistory(canvas, userEvent), /16:10/, userEvent);
    await oldVersion(canvas);
    await expect(canvas.queryByRole("complementary", { name: "History" })).toBeNull();
    for (const back of ["All Versions", "Back"]) {
      await userEvent.click(canvas.getByRole("button", { name: back }));
      const list = await canvas.findByRole("complementary", { name: "History" });
      await expect(canvas.queryByRole("region", { name: "An old Version" })).toBeNull();
      await choose(list, /16:10/, userEvent);
      await oldVersion(canvas);
    }
    const version = await oldVersion(canvas);
    await expect(await within(version).findByText(/hedgehog/)).toBeVisible();
    await expect(version.scrollWidth).toBe(version.clientWidth);
    await expect(within(version).getByRole("button", { name: "Back to now" })).toBeVisible();
  },
});

/** Restored on a phone, the Page itself shows. */
export const RestoredOnAPhone = meta.story({
  ...withHistory(week, "?history=2"),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const version = await oldVersion(canvas);
    await userEvent.click(
      await within(version).findByRole("button", { name: "Restore this Version" }),
    );
    const text = await canvas.findByRole("textbox", { name: "Text" });
    await waitFor(() => expect(text).toHaveTextContent("Turn the compost"));
    await expect(canvas.queryByRole("complementary", { name: "History" })).toBeNull();
    await waitFor(() => expect(text.querySelector("[data-arrived]")).toBeNull());
  },
});

/** In German: the list by day, and a Version with who made it. */
export const AVersionInGerman = meta.story({
  ...withHistory(week, "?history=all"),
  globals: { language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    const list = await canvas.findByRole("complementary", { name: "Verlauf" });
    await choose(list, /16:10/, userEvent);
    const version = await canvas.findByRole("region", { name: "Eine alte Version" });
    await waitFor(() => expect(version).toHaveTextContent("Gestern, 16:10, von Claude"));
    await expect(
      within(version).getByRole("button", { name: "Diese Version wiederherstellen" }),
    ).toBeVisible();
  },
});
