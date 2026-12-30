import { applyTheme } from "@loom/ui/lib/document-theme";
import { loomTheme, resolveTheme } from "@loom/ui/lib/theme";
import { pageTitle, type Page } from "@loom/contract";
import type { PageDoc } from "@loom/pages";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within } from "storybook/test";
import { appAt } from "../../.storybook/app-at.ts";
import {
  type Canvas,
  caretIn,
  kept,
  type Loaded,
  serverOf,
  textOf,
  titleOf,
  writingOn,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { ids } from "../../.storybook/sidebar-data.ts";
import { chatsChangingPages } from "../chats/chat-samples.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import {
  callout,
  checklist,
  docOf,
  everyBlock,
  heading,
  line,
  longText,
  pageIds,
  samplePage,
  table,
} from "./page-samples.ts";

// A Page, open in the frame, on a server that lives in the story.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const plan = samplePage(pageIds.plan, "The first version of Pages", 50);
const untitled = samplePage(pageIds.untitled, "", 0);

/** Resolves once the Page is called this wherever it shows: over its text, in the tree and in the top bar. */
async function called(canvas: Canvas, title: string) {
  await waitFor(async () => expect(await titleOf(canvas)).toHaveValue(title));
  const way = within(canvas.getByRole("navigation", { name: "Breadcrumb" }));
  await waitFor(() => expect(way.getByText(title)).toHaveAttribute("aria-current", "page"));
  const nav = within(canvas.getByRole("list", { name: "Projects" }));
  await waitFor(() =>
    expect(nav.getByRole("link", { name: title })).toHaveAttribute("aria-current", "page"),
  );
}

/** A new one: empty, the caret in its title. Enter goes on into the text, and no letter is lost. */
export const New = meta.story({
  ...writingOn(untitled),
  play: async ({ canvas }) => {
    const title = await titleOf(canvas);
    await waitFor(() => expect(title).toHaveFocus());
    await expect(title).toHaveAttribute("placeholder", "Untitled");
    const nav = within(await canvas.findByRole("list", { name: "Projects" }));
    await expect(nav.getByRole("link", { name: "Untitled" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    const way = within(canvas.getByRole("navigation", { name: "Breadcrumb" }));
    await expect(way.getByText("Untitled")).toBeVisible();
    await expect(way.getByRole("link", { name: "loom-reimagined" })).toBeVisible();
  },
});

const fontOf = (element: HTMLElement) => getComputedStyle(element).fontFamily;
const onEveryBlock = writingOn(plan, everyBlock);

/** In a theme that names a serif for Pages: the title and the text are in it, and nothing around them. */
export const InAThemesPageFont = meta.story({
  ...onEveryBlock,
  beforeEach: [
    onEveryBlock.beforeEach,
    () => {
      applyTheme(resolveTheme({ fonts: { page: "Literata" } }));
      return () => applyTheme(loomTheme);
    },
  ],
  play: async ({ canvas }) => {
    await expect(fontOf(await titleOf(canvas))).toMatch(/^"Literata Variable"/);
    await expect(fontOf(await textOf(canvas))).toMatch(/^"Literata Variable"/);
    await expect(fontOf(canvas.getByRole("navigation", { name: "Breadcrumb" }))).toMatch(
      /^"Inter Variable"/,
    );
  },
});

/** Typed from the title on, without a pause at Enter. */
export const FromTheTitleIntoTheText = meta.story({
  ...writingOn(untitled),
  play: async ({ canvas, loaded, userEvent }) => {
    const title = await titleOf(canvas);
    await waitFor(() => expect(title).toHaveFocus());
    await userEvent.keyboard("Beds{Enter}Beans by the fence");
    await expect(title).toHaveValue("Beds");
    await kept(loaded, untitled.id, "Beans by the fence");
    await expect(serverOf(loaded, untitled.id).title).toBe("Beds");
    // Up from the first line is back in the title.
    await userEvent.keyboard("{ArrowUp}");
    await expect(title).toHaveFocus();
    await userEvent.keyboard(" 2027");
    await waitFor(() => expect(serverOf(loaded, untitled.id).title).toBe("Beds 2027"));
    await called(canvas, "Beds 2027");
  },
});

/** Every kind of block so far. */
export const EveryBlock = meta.story({
  ...writingOn(plan, everyBlock),
  play: async ({ canvas }) => {
    const text = await textOf(canvas);
    const inText = within(text);
    await expect(text).not.toHaveFocus();
    await expect(
      canvas
        .getAllByRole("heading")
        .filter((each) => text.contains(each))
        .map(({ ariaLevel }) => ariaLevel),
      // The last two stand in columns.
    ).toEqual(["2", "3", "4", "4", "4"]);
    await expect(inText.getByRole("checkbox", { name: "Try it on the phone" })).toBeChecked();
    // Tiptap's copy of an item's words beside its box would be a second one here.
    await expect(inText.getAllByText("Try it on the phone")).toHaveLength(1);
    // 16 px at 1.6 in a column of 43rem, with 3.5rem beside it.
    const words = getComputedStyle(inText.getByText(/^Everything is kept/));
    await expect([words.fontSize, words.lineHeight]).toEqual(["16px", "25.6px"]);
    await expect(text.getBoundingClientRect().width).toBe(43 * 16);
    const column = text.closest("article")!;
    await expect(getComputedStyle(column).paddingLeft).toBe("56px");
  },
});

/** Signs at the start of a line make headings and lists. */
export const MadeByTyping = meta.story({
  ...writingOn(plan),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    await userEvent.click(text);
    await userEvent.keyboard("# Large{Enter}## Middle{Enter}### Small{Enter}");
    await userEvent.keyboard("- Bullet{Enter}{Enter}1. First{Enter}Second{Enter}{Enter}");
    await userEvent.keyboard("[[] To do{Enter}[[x] Not a box");
    await kept(
      loaded,
      plan.id,
      ["Large", "Middle", "Small", "Bullet", "First", "Second", "To do", "[x] Not a box"].join(
        "\n",
      ),
    );
    const kinds: string[] = [];
    serverOf(loaded, plan.id).doc.forEach(({ type, attrs }) => {
      kinds.push(type.name === "heading" ? `heading ${attrs["level"]}` : type.name);
    });
    await expect(kinds).toEqual([
      "heading 1",
      "heading 2",
      "heading 3",
      "bulletList",
      "orderedList",
      "taskList",
    ]);
  },
});

/** "> " makes a quote, which Enter on an empty line leaves; "---" makes a divider. */
export const AQuoteAndADividerByTyping = meta.story({
  ...writingOn(plan),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    await userEvent.click(text);
    await userEvent.keyboard("> One{Enter}Two{Enter}{Enter}Below{Enter}---After");
    await kept(loaded, plan.id, "One\nTwo\nBelow\nAfter");
    const kinds: string[] = [];
    serverOf(loaded, plan.id).doc.forEach(({ type }) => kinds.push(type.name));
    await expect(kinds).toEqual(["blockquote", "paragraph", "horizontalRule", "paragraph"]);
  },
});

/** Ctrl+Z right after one of the signs gives the plain characters back, and once more takes them. */
export const TakingBackASign = meta.story({
  ...writingOn(plan),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    await userEvent.click(text);
    for (const [typed, plain, kind] of [
      ["# ", "# ", "H1"],
      ["- ", "- ", "UL"],
      ["1. ", "1. ", "OL"],
      ["[[] ", "[] ", "UL"],
      ["> ", "> ", "BLOCKQUOTE"],
      ["---", "---", "HR"],
    ] as const) {
      await userEvent.keyboard(typed);
      await expect(text.firstElementChild!.tagName).toBe(kind);
      await userEvent.keyboard("{Control>}z{/Control}");
      await expect(text.firstElementChild!.tagName).toBe("P");
      await expect(text.textContent).toBe(plain);
      await userEvent.keyboard("{Control>}z{/Control}");
      await expect(text.textContent).toBe("");
    }
    await userEvent.keyboard("# Kept");
    await kept(loaded, plan.id, "Kept");
  },
});

/** Ticking a box is a change like any other. */
export const TickingABox = meta.story({
  ...writingOn(plan, docOf(checklist(["Water the beans", false], ["Turn the compost", false]))),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await canvas.findByRole("checkbox", { name: "Turn the compost" }));
    await waitFor(() =>
      expect(serverOf(loaded, plan.id).doc.child(0).child(1).attrs["checked"]).toBe(true),
    );
    await expect(canvas.getByRole("checkbox", { name: "Water the beans" })).not.toBeChecked();
  },
});

const body = () => within(document.body);
const wideWindow = { viewport: { value: "wide" } };
const beds = samplePage(pageIds.plan, "Beds by month", 50);
const months = ["March", "April", "May", "June", "July", "August", "September", "October"];
const longTable = docOf(
  line("What is done where, from the first warm days to the first frost."),
  table(
    ["Bed", ...months],
    ["By the fence", "Dig", "Sow beans", "Tie up", "Water", "Pick", "Pick", "Clear", "Compost"],
    ["By the path", "Sow peas", "Thin", "Pick", "Clear", "Sow kale", "Water", "Pick", "Pick"],
  ),
);

/** All the room beside the sidebar: a table that a column would scroll shows whole. */
export const FullWidth = meta.story({
  ...writingOn({ ...beds, wide: true }, longTable),
  globals: wideWindow,
  play: async ({ canvas }) => {
    const text = await textOf(canvas);
    const main = canvas.getByRole("main");
    // But for the room "+" and the grip need.
    await expect(text.getBoundingClientRect().width).toBe(main.clientWidth - 2 * 56);
    const scrolls = within(text).getByRole("table").closest(".table-scroll")!;
    await expect(scrolls.scrollWidth).toBe(scrolls.clientWidth);
    await expect(main.scrollWidth).toBe(main.clientWidth);
  },
});

/** "Full width" in its "…" widens it at once, and again gives it its column back. */
export const FullWidthPicked = meta.story({
  ...writingOn(beds, longTable),
  globals: wideWindow,
  play: async ({ canvas, userEvent }) => {
    const text = await textOf(canvas);
    const width = () => text.getBoundingClientRect().width;
    const column = 43 * 16;
    // Its row in the sidebar has a "…" of that name too.
    const more = within(canvas.getByRole("banner")).getByRole("button", {
      name: "More for Beds by month",
    });
    const pick = async (name: string) => {
      await userEvent.click(more);
      await userEvent.click(await body().findByRole("menuitem", { name }));
      await waitFor(() => expect(body().queryByRole("menu")).toBeNull());
    };
    await expect(width()).toBe(column);
    await pick("Full width");
    await waitFor(() => expect(width()).toBeGreaterThan(column));
    await pick("Full width Now");
    await waitFor(() => expect(width()).toBe(column));
    await userEvent.click(more);
    await expect(await body().findByRole("menuitem", { name: "Full width" })).toBeVisible();
  },
});

/** A long one: it scrolls under the top bar. */
export const Long = meta.story({
  ...writingOn(
    samplePage(pageIds.long, "What grew where, week by week, in the long summer of the fence", 90),
    longText,
  ),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("heading", { name: "Week 12" })).toBeInTheDocument();
    const main = canvas.getByRole("main");
    await expect(main.scrollHeight).toBeGreaterThan(main.clientHeight);
    await expect(main.scrollWidth).toBe(main.clientWidth);
  },
});

/** Words arrive from another window: their block is tinted, and the caret stays at its own. */
export const AChangeArrives = meta.story({
  ...writingOn(
    plan,
    docOf(
      heading(1, "Milestones"),
      line("The editor comes first."),
      line("Links and pictures come after it."),
    ),
  ),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    const first = await within(text).findByText("The editor comes first.");
    caretIn(first, "The editor".length);
    await userEvent.keyboard(" itself");
    await kept(
      loaded,
      plan.id,
      "Milestones\nThe editor itself comes first.\nLinks and pictures come after it.",
    );
    // In the same paragraph, before the caret, and in the one below.
    serverOf(loaded, plan.id).typeElsewhere("In May: ", "Milestones".length + 3);
    serverOf(loaded, plan.id).typeElsewhere(" In June.");
    await waitFor(() =>
      expect(text).toHaveTextContent(/In May: The editor itself comes first\..*In June\./),
    );
    const tinted = () => [...text.querySelectorAll("[data-arrived]")].map((each) => each.tagName);
    await expect(tinted()).toEqual(["P", "P"]);
    await userEvent.keyboard(", as ever,");
    await kept(
      loaded,
      plan.id,
      "Milestones\nIn May: The editor itself, as ever, comes first.\nLinks and pictures come after it. In June.",
    );
  },
});

/** The tint goes by itself. */
export const AChangeHasSettled = meta.story({
  ...writingOn(plan, docOf(line("Alone on the Page."))),
  play: async ({ canvas, loaded }) => {
    const text = await textOf(canvas);
    serverOf(loaded, plan.id).typeElsewhere("Not ", 1);
    await waitFor(() => expect(text.querySelector("[data-arrived]")).toBeInTheDocument());
    const since = performance.now();
    await waitFor(() => expect(text.querySelector("[data-arrived]")).toBeNull());
    await expect(performance.now() - since).toBeGreaterThan(1200);
  },
});

/** Ctrl+Z takes back what was typed here, and leaves what came from elsewhere. */
export const TakingBackOnlyItsOwn = meta.story({
  ...writingOn(plan, docOf(line("Bread"))),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    caretIn(await within(text).findByText("Bread"), 5);
    await userEvent.keyboard(", eggs");
    await kept(loaded, plan.id, "Bread, eggs");
    serverOf(loaded, plan.id).typeElsewhere("Milk, ", 1);
    await waitFor(() => expect(text).toHaveTextContent("Milk, Bread, eggs"));
    await userEvent.keyboard("{Control>}z{/Control}");
    await kept(loaded, plan.id, "Milk, Bread");
    await userEvent.keyboard("{Control>}z{/Control}");
    await expect(text).toHaveTextContent("Milk, Bread");
  },
});

/** The title changes elsewhere while the person is in it: their caret stays by its letters. */
export const ATitleArrives = meta.story({
  ...writingOn(samplePage(pageIds.plan, "Plan for May", 50)),
  play: async ({ canvas, loaded, userEvent }) => {
    const title = await titleOf(canvas);
    await textOf(canvas);
    title.focus();
    await userEvent.keyboard("{Home}{ArrowRight>4/}");
    serverOf(loaded, plan.id).retitleElsewhere("The Plan for May");
    await waitFor(() => expect(title).toHaveValue("The Plan for May"));
    await userEvent.keyboard("s");
    await expect(title).toHaveValue("The Plans for May");
    await called(canvas, "The Plans for May");
  },
});

const about = samplePage(pageIds.workspace, "What the README has to say", 30, {
  workspaceId: ids.needsYou,
});

/** A Page in a Workspace: the way to it, and its row, go through the Workspace. */
export const InAWorkspace = meta.story({
  ...writingOn(
    about,
    docOf(
      line("One screen, no more: what Loom is, how to start it, where the rest is."),
      checklist(["A picture of the tree", false], ["The two commands", true]),
    ),
  ),
  play: async ({ canvas }) => {
    await textOf(canvas);
    const way = within(canvas.getByRole("navigation", { name: "Breadcrumb" }));
    await expect(way.getByRole("link", { name: "Rewrite the README" })).toBeVisible();
    const inWorkspace = within(await canvas.findByRole("list", { name: "In Rewrite the README" }));
    await expect(inWorkspace.getByRole("link", { name: pageTitle(about) })).toHaveAttribute(
      "aria-current",
      "page",
    );
  },
});

/** Going elsewhere right after typing loses nothing: the rest is still sent. */
export const LeftWhileTyping = meta.story({
  ...writingOn(plan, docOf(line("Bread"))),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    caretIn(await within(text).findByText("Bread"), 5);
    await userEvent.keyboard(", eggs");
    within(canvas.getByRole("list", { name: "Projects" }))
      .getByRole("link", { name: "Reading list" })
      .click();
    await called(canvas, "Reading list");
    await kept(loaded, plan.id, "Bread, eggs");
  },
});

/** The server refused what was typed, so the copy stops, and says so. */
export const NotKept = meta.story({
  ...writingOn(plan, docOf(line("Bread"), callout("💡", "The baker is closed on Mondays."))),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    serverOf(loaded, plan.id).refusals.push(
      Object.assign(new Error("This change doesn't fit the Page."), { status: 400 }),
    );
    caretIn(await within(text).findByText("Bread"), 5);
    await userEvent.keyboard(" and butter");
    await expect(await canvas.findByRole("alert")).toHaveTextContent(
      /couldn't keep what you changed here last/,
    );
    // They are still there to copy.
    await expect(text).toHaveTextContent("Bread");
    await waitFor(() => expect(text).toHaveAttribute("contenteditable", "false"));
    // What would change a block is gone with the typing.
    const icon = { name: "Change the callout's icon" };
    await waitFor(() => expect(canvas.queryByRole("button", icon)).toBeNull());
  },
});

/** A newer Loom wrote the Page, on a window that hasn't been reloaded. */
export const FromANewerLoom = meta.story({
  ...writingOn(plan, everyBlock, 99),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("alert")).toHaveTextContent(/A newer Loom/);
    await expect(canvas.queryByRole("textbox", { name: "Text" })).toBeNull();
    await expect(await titleOf(canvas)).toHaveAttribute("readonly");
  },
});

/** Its address, once it is no longer there. */
export const NoLongerThere = meta.story({
  ...appAt(`/pages/${pageIds.long}`),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("This Page is no longer in Loom.")).toBeVisible();
  },
});

const phone = { viewport: { value: "phone" } };

/** A new one on a phone. */
export const NewOnAPhone = meta.story({
  ...writingOn(untitled),
  globals: phone,
  play: async ({ canvas }) => {
    const title = await titleOf(canvas);
    await waitFor(() => expect(title).toHaveFocus());
  },
});

/** Every kind of block on a phone: each box is a thumb's size, and nothing goes past the edge. */
export const EveryBlockOnAPhone = meta.story({
  ...writingOn(plan, everyBlock),
  globals: phone,
  play: async ({ canvas }) => {
    await textOf(canvas);
    const main = canvas.getByRole("main");
    await expect(main.scrollWidth).toBe(main.clientWidth);
  },
});

/** A long one on a phone. */
export const LongOnAPhone = meta.story({
  ...writingOn(
    samplePage(pageIds.long, "What grew where, week by week, in the long summer of the fence", 90),
    longText,
  ),
  globals: phone,
  play: async ({ canvas }) => {
    await textOf(canvas);
    const main = canvas.getByRole("main");
    await expect(main.scrollWidth).toBe(main.clientWidth);
  },
});

/** Wide elsewhere, it is as any other on a phone, where the menu has no line for it. */
export const FullWidthOnAPhone = meta.story({
  ...writingOn({ ...beds, wide: true }, longTable),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    const main = canvas.getByRole("main");
    await expect(main.scrollWidth).toBe(main.clientWidth);
    await userEvent.click(canvas.getByRole("button", { name: "More for Beds by month" }));
    await expect(await body().findByRole("menuitem", { name: "History" })).toBeVisible();
    await expect(body().queryByRole("menuitem", { name: /^Full width/ })).toBeNull();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body().queryByRole("menu")).toBeNull());
  },
});

/** A change arrives on a phone. */
export const AChangeArrivesOnAPhone = meta.story({
  ...writingOn(
    plan,
    docOf(line("The editor comes first."), line("Links and pictures come after it.")),
  ),
  globals: phone,
  play: async ({ canvas, loaded }) => {
    const text = await textOf(canvas);
    serverOf(loaded, plan.id).typeElsewhere(" In June.");
    await waitFor(() => expect(text.querySelector("[data-arrived]")).toBeInTheDocument());
  },
});

/** Claude writes on the Page that shows, in a chat that is at work. */
function claudeWritesOn(page: Page, doc: PageDoc) {
  const story = writingOn(page, doc);
  return {
    ...story,
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      const undo = story.beforeEach({ loaded });
      const queryClient = loaded.queryClient as QueryClient;
      queryClient.setQueryData(sessionsQuery.queryKey, (sessions = []) => [
        ...sessions,
        { ...chatsChangingPages.changing.session, editing: [page.id] },
      ]);
      return undo;
    },
  };
}
const editingChat = chatsChangingPages.changing.session;

/** While Claude writes on it the top bar says so, and leads to that chat. What it wrote is tinted. */
export const ClaudeIsEditing = meta.story({
  ...claudeWritesOn(plan, everyBlock),
  play: async ({ canvas, loaded }) => {
    await textOf(canvas);
    const bar = within(canvas.getByRole("banner"));
    const says = await bar.findByRole("link", { name: "Claude is editing" });
    await expect(says).toHaveAttribute(
      "href",
      `/projects/${editingChat.projectId}/chats/${editingChat.id}`,
    );
    serverOf(loaded, plan.id).typeElsewhere(" Claude wrote this.");
    await waitFor(async () =>
      expect((await textOf(canvas)).querySelector("[data-arrived]")).toHaveTextContent(
        "Claude wrote this.",
      ),
    );
    // Its turn ends.
    const queryClient = loaded.queryClient as QueryClient;
    queryClient.setQueryData(sessionsQuery.queryKey, (sessions = []) =>
      sessions.map(({ editing: _done, ...session }) => session),
    );
    await waitFor(() => expect(bar.queryByRole("link", { name: "Claude is editing" })).toBeNull());
  },
});

/** The same as it looks all the while. */
export const ClaudeIsStillEditing = meta.story({
  ...claudeWritesOn(plan, everyBlock),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("link", { name: "Claude is editing" })).toBeVisible();
  },
});

/** On a phone it hangs below the bar, which keeps the Page's name. */
export const ClaudeIsEditingOnAPhone = meta.story({
  ...claudeWritesOn(plan, everyBlock),
  globals: phone,
  play: async ({ canvas, canvasElement }) => {
    const says = await canvas.findByRole("link", { name: "Claude is editing" });
    await expect(canvasElement.ownerDocument.documentElement.scrollWidth).toBe(360);
    await expect(says.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      canvas.getByRole("banner").getBoundingClientRect().bottom,
    );
  },
});

/** A Page in a Workspace, on a phone. */
export const InAWorkspaceOnAPhone = meta.story({
  ...writingOn(about, docOf(line("One screen, no more: what Loom is, how to start it."))),
  globals: phone,
  play: async ({ canvas }) => {
    await textOf(canvas);
  },
});
