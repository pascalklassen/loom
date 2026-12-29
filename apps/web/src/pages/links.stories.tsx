import type { Page, TrashEntry } from "@loom/contract";
import { toast } from "@loom/ui/components/sonner";
import type { QueryClient } from "@tanstack/react-query";
import type { Node } from "@tiptap/pm/model";
import { expect, fn, screen, spyOn, waitFor, within } from "storybook/test";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import {
  serverOf,
  textOf,
  writingOn,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { ids } from "../../.storybook/sidebar-data.ts";
import { orpc } from "../rpc/client.ts";
import { useConnection } from "../rpc/connection.ts";
import { trashQuery } from "../trash/trash-query.ts";
import { seedHistory } from "./history-samples.ts";
import {
  bullets,
  callout,
  code,
  docOf,
  heading,
  line,
  lineWith,
  linked,
  linkTo,
  looking,
  pageIds,
  quote,
  samplePage,
  table,
} from "./page-samples.ts";
import { pagesQuery } from "./pages-query.ts";

// Selected words, with the bar over them, and links: to other Pages, made with "@",
// and to websites.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const id = (last: number) => `9d000000-0000-4000-8000-00000000000${last}`;
const page = samplePage(pageIds.plan, "Beds for next year", 50);
const compost = samplePage(id(1), "Compost", 30, { icon: "🪱" });
const bedrock = samplePage(id(2), "Bedrock under the lawn", 400);
const linen = samplePage(id(3), "Bed linen", 5, { projectId: "docs" });
const old = samplePage(id(4), "The beds of last year", 900, { icon: "🍂" });
const beans = samplePage(id(5), "Beans", 60, { icon: "🫘" });
const untitled = samplePage(id(6), "", 1);
const around = [compost, bedrock, linen, old, untitled];
const beansGone: TrashEntry = {
  kind: "page",
  id: beans.id,
  at: Date.now() - 86_400_000,
  by: { kind: "person" },
  pages: [beans],
};

/** The story at the Page with this text, among others, with one in the Trash. */
function writing(
  doc?: Parameters<typeof writingOn>[1],
  {
    pages = around,
    here = page,
    more,
  }: {
    pages?: Page[];
    here?: Page;
    /** What it returns undoes it. */
    more?: (queryClient: QueryClient, loaded: Loaded) => (() => void) | void;
  } = {},
) {
  const story = writingOn(here, doc);
  return {
    ...story,
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      const undo = story.beforeEach({ loaded });
      const queryClient = loaded.queryClient as QueryClient;
      queryClient.setQueryData(pagesQuery.queryKey, [here, ...pages]);
      queryClient.setQueryData(trashQuery.queryKey, [beansGone]);
      const undoMore = more?.(queryClient, loaded);
      return () => {
        undoMore?.();
        undo?.();
      };
    },
  };
}
const phone = { viewport: { value: "phone" } };

/** The text the server has, a line for each line: *words with looks*, [words](address), <the Page's id>. */
function written(loaded: Loaded): string[] {
  const lines: string[] = [];
  const signs: Record<string, string> = { bold: "**", italic: "_", strike: "~~", code: "`" };
  const inline = (node: Node) => {
    if (!node.isText)
      return `<${[page, beans, ...around].find((each) => each.id === node.attrs["id"])?.title ?? node.type.name}>`;
    return node.marks.reduceRight(
      (words, { type, attrs }) =>
        type.name === "link"
          ? `[${words}](${attrs["href"]})`
          : `${signs[type.name]}${words}${signs[type.name]}`,
      node.text!,
    );
  };
  serverOf(loaded, page.id).doc.descendants((node) => {
    if (!node.isTextblock) return true;
    const own = node.type.name === "heading" ? `${"#".repeat(node.attrs["level"])} ` : "";
    lines.push(own + node.children.map(inline).join(""));
    return false;
  });
  return lines;
}
const becomes = (loaded: Loaded, ...lines: string[]) =>
  waitFor(() => expect(written(loaded)).toEqual(lines));

/** Selects these words, wherever they are in the text. */
async function select(canvas: Canvas, words: string): Promise<void> {
  const text = await textOf(canvas);
  await waitFor(() => expect(text.textContent).toContain(words));
  const letters = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
  while (letters.nextNode()) {
    const node = letters.currentNode as Text;
    const at = node.data.indexOf(words);
    if (at === -1) continue;
    text.focus();
    document.getSelection()!.setBaseAndExtent(node, at, node, at + words.length);
    return;
  }
  throw new Error(`“${words}” isn't in one piece`);
}
/** Puts the caret at the end of these words. */
async function caretAfter(canvas: Canvas, words: string): Promise<void> {
  await select(canvas, words);
  document.getSelection()!.collapseToEnd();
}
const bar = (canvas: Canvas) => canvas.findByRole("toolbar", { name: "Selected text" });
const card = (canvas: Canvas) => canvas.findByRole("group", { name: "Link" });
const list = () => screen.findByRole("listbox", { name: "Link a Page" });
const listIsGone = () => waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
const offered = async () =>
  within(await list())
    .getAllByRole("option")
    .map((option) => option.innerText.replaceAll(/\s+/g, " ").trim());

async function paste(canvas: Canvas, data: Record<string, string>): Promise<void> {
  const clipboardData = new DataTransfer();
  for (const [type, each] of Object.entries(data)) clipboardData.setData(type, each);
  (await textOf(canvas)).dispatchEvent(
    new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
  );
}
async function copied(canvas: Canvas): Promise<DataTransfer> {
  const clipboardData = new DataTransfer();
  (await textOf(canvas)).dispatchEvent(
    new ClipboardEvent("copy", { clipboardData, bubbles: true, cancelable: true }),
  );
  return clipboardData;
}
/** What Loom writes to the clipboard while the story does this. */
async function wroteToClipboard(during: () => Promise<void>): Promise<string> {
  const write = fn(async (_text: string) => {});
  const { clipboard } = navigator;
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: write },
  });
  try {
    await during();
    await waitFor(() => expect(write).toHaveBeenCalledOnce());
    return write.mock.calls[0]![0];
  } finally {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: clipboard });
  }
}

// ---------------------------------------------------------------- the bar over selected words

const plain = docOf(
  heading(1, "Along the fence"),
  line("Beans need something to climb, so they stand behind the peas."),
  line("The row nearest the path is kept for what gets picked every day."),
);

/** The bar: the kind of block, how the words look, and where they lead. */
export const SelectedText = meta.story({
  ...writing(plain),
  play: async ({ canvas }) => {
    await select(canvas, "something to climb");
    const shown = within(await bar(canvas));
    await expect(shown.getAllByRole("button").map((each) => each.ariaLabel)).toEqual([
      "Turn into, now Text",
      "Bold",
      "Italic",
      "Strikethrough",
      "Code",
      "Link",
      "Ask Claude about this",
    ]);
    // Over the words, and not on them.
    const { bottom } = (await bar(canvas)).getBoundingClientRect();
    const words = document.getSelection()!.getRangeAt(0).getBoundingClientRect();
    await waitFor(() => expect(bottom).toBeLessThanOrEqual(words.top));
  },
});

/** Each look by its button, which says what the words have, and by its shortcut. */
export const Looks = meta.story({
  ...writing(docOf(line("one two three four"))),
  play: async ({ canvas, loaded, userEvent }) => {
    await select(canvas, "one");
    const press = async (name: string) =>
      userEvent.click(within(await bar(canvas)).getByRole("button", { name }));
    await press("Bold");
    await becomes(loaded, "**one** two three four");
    const bold = within(await bar(canvas)).getByRole("button", { name: "Bold" });
    await waitFor(() => expect(bold).toBePressed());
    await press("Bold");
    await becomes(loaded, "one two three four");
    await press("Italic");
    await select(canvas, "two");
    await press("Strikethrough");
    await select(canvas, "three");
    await press("Code");
    await becomes(loaded, "_one_ ~~two~~ `three` four");

    await select(canvas, "one");
    await userEvent.keyboard("{Control>}i{/Control}");
    await select(canvas, "two");
    await userEvent.keyboard("{Control>}{Shift>}s{/Shift}b{/Control}");
    await select(canvas, "three");
    await userEvent.keyboard("{Control>}e{/Control}");
    await select(canvas, "four");
    await userEvent.keyboard("{Control>}i{/Control}");
    await becomes(loaded, "one **two** three _four_");
  },
});

/** How words can look, by themselves and together. */
export const EveryLook = meta.story({
  ...writing(
    docOf(
      heading(1, "What the words can be"),
      lineWith(
        "Beans need ",
        looking("warmth", "bold"),
        ", peas ",
        looking("don't", "italic"),
        ", and ",
        looking("squash in March", "strike"),
        " is too early. Run ",
        looking("pnpm sow", "code"),
        " when ",
        looking("all of it", "bold", "italic"),
        " is in.",
      ),
    ),
  ),
  play: async ({ canvas }) => {
    const { getByText } = within(await textOf(canvas));
    await expect(Number(getComputedStyle(getByText("warmth")).fontWeight)).toBeGreaterThan(500);
    await expect(getComputedStyle(getByText("don't")).fontStyle).toBe("italic");
    await expect(getComputedStyle(getByText("pnpm sow")).fontFamily).toMatch(/mono/i);
  },
});

/** The kind of block, from the bar: every block the selection is in becomes it. */
export const TurnedIntoFromTheBar = meta.story({
  ...writing(plain),
  play: async ({ canvas, loaded, userEvent }) => {
    await select(canvas, "something to climb");
    await userEvent.click(
      within(await bar(canvas)).getByRole("button", { name: "Turn into, now Text" }),
    );
    const menu = within(await screen.findByRole("menu"));
    await expect(menu.getByRole("menuitem", { name: /^Text/ })).toBeVisible();
    await userEvent.click(menu.getByRole("menuitem", { name: /^Heading/ }));
    await becomes(
      loaded,
      "# Along the fence",
      "## Beans need something to climb, so they stand behind the peas.",
      "The row nearest the path is kept for what gets picked every day.",
    );
    // The words are still selected, and their block has shortcuts for its kind too.
    await waitFor(() => expect(document.getSelection()!.toString()).toBe("something to climb"));
    await waitFor(async () => expect(await textOf(canvas)).toHaveFocus());
    await userEvent.keyboard("{Control>}{Alt>}1{/Alt}{/Control}");
    await waitFor(() => expect(written(loaded)[1]).toMatch(/^# Beans/));
    await userEvent.keyboard("{Control>}{Alt>}0{/Alt}{/Control}");
    await waitFor(() => expect(written(loaded)[1]).toMatch(/^Beans/));
  },
});

/** In a callout, a quote and a cell the bar is there too; in code it isn't, whose letters have no looks. */
export const WhereTheBarIs = meta.story({
  ...writing(
    docOf(
      callout("💡", "Keep the callout short."),
      quote("Plant the quote early."),
      table(["Kind", "Sown"], ["Runner", "In May"]),
      code("ts", "const beans = 2;"),
    ),
  ),
  play: async ({ canvas, loaded, userEvent }) => {
    for (const words of ["callout", "quote", "Runner"]) {
      await select(canvas, words);
      await expect(await bar(canvas)).toBeVisible();
      await userEvent.keyboard("{Control>}b{/Control}");
    }
    await becomes(
      loaded,
      "Keep the **callout** short.",
      "Plant the **quote** early.",
      "Kind",
      "Sown",
      "**Runner**",
      "In May",
      "const beans = 2;",
    );
    // A cell stays a cell, so its bar has no kinds.
    await expect(within(await bar(canvas)).queryByRole("button", { name: /Turn into/ })).toBeNull();
    const letters = (await textOf(canvas)).querySelector("pre code")!;
    const first = document.createTreeWalker(letters, NodeFilter.SHOW_TEXT).nextNode()!;
    document.getSelection()!.setBaseAndExtent(first, 0, first, 3);
    await waitFor(() =>
      expect(canvas.queryByRole("toolbar", { name: "Selected text" })).toBeNull(),
    );
  },
});

/** On a phone it keeps inside the page, with each button a thumb's size. */
export const SelectedTextOnAPhone = meta.story({
  ...writing(plain),
  globals: phone,
  play: async ({ canvas }) => {
    await select(canvas, "behind the peas");
    const { left, right } = (await bar(canvas)).getBoundingClientRect();
    await expect(left).toBeGreaterThanOrEqual(0);
    await expect(right).toBeLessThanOrEqual(window.innerWidth);
  },
});

const lines = docOf(
  ...Array.from({ length: 40 }, (_, index) =>
    line(`Row ${index + 1} is sown once the soil is warm.`),
  ),
);
const seen = (canvas: Canvas) => canvas.getByRole("main").getBoundingClientRect();
async function isSeen(canvas: Canvas, element: HTMLElement): Promise<void> {
  await waitFor(() => {
    const { top, bottom } = element.getBoundingClientRect();
    expect(top).toBeGreaterThanOrEqual(seen(canvas).top);
    expect(bottom).toBeLessThanOrEqual(seen(canvas).bottom);
  });
}

/** More words than the window shows: the bar is at the top of what is seen of them. */
export const SelectedPastTheWindow = meta.story({
  ...writing(lines),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "Row 20");
    const main = canvas.getByRole("main");
    main.scrollTop = 500;
    await userEvent.keyboard("{Control>}a{/Control}");
    await isSeen(canvas, await bar(canvas));
    // It comes along as the person scrolls on.
    main.scrollTop = 600;
    await isSeen(canvas, await bar(canvas));
    // From the first line on it is over that again.
    main.scrollTop = 0;
    const first = within(await textOf(canvas)).getByText(/^Row 1 /);
    await waitFor(async () =>
      expect((await bar(canvas)).getBoundingClientRect().bottom).toBeLessThanOrEqual(
        first.getBoundingClientRect().top,
      ),
    );
    main.scrollTop = 500;
    await isSeen(canvas, await bar(canvas));
  },
});

/** A press on a line near the edge leaves the text where it is, so the words under the pointer are the ones. */
export const PressingALineAtTheEdge = meta.story({
  ...writing(lines),
  play: async ({ canvas, userEvent }) => {
    const main = canvas.getByRole("main");
    const row = within(await textOf(canvas)).getByText(/^Row 20 /);
    // Each from its own place: a press on words that are selected would drag them.
    for (const [under, start] of [
      [10, 60],
      [40, 20],
    ] as const) {
      main.scrollTop += row.getBoundingClientRect().top - seen(canvas).top - under;
      const { scrollTop } = main;
      const { left, top } = row.getBoundingClientRect();
      const press = { target: row, coords: { clientX: left + start, clientY: top + 12 } };
      await userEvent.pointer([
        { keys: "[MouseLeft>]", ...press },
        { target: row, coords: { clientX: left + 160, clientY: top + 12 } },
        { keys: "[/MouseLeft]" },
      ]);
      await waitFor(() => expect(document.getSelection()!.toString()).not.toBe(""));
      await expect(row.textContent).toContain(document.getSelection()!.toString());
      await expect(main.scrollTop).toBe(scrollTop);
    }
    // While typing there the line keeps clear of the edge.
    main.scrollTop += row.getBoundingClientRect().top - seen(canvas).top - 10;
    await userEvent.keyboard("The last row");
    await waitFor(() =>
      expect(row.getBoundingClientRect().top - seen(canvas).top).toBeGreaterThan(40),
    );
  },
});

// ---------------------------------------------------------------- "@"

/** "@" lists the Pages by name, those of this Project first; the last line makes a new one. */
export const LinkingAPage = meta.story({
  ...writing(docOf(line("What we did before: "))),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "What we did before: ");
    await userEvent.keyboard("@bed");
    await expect(await offered()).toEqual([
      "Bedrock under the lawn",
      "🍂 The beds of last year",
      "Bed linen loom-docs",
      "New Page “bed” in this Page",
    ]);
  },
});

/** The arrow keys go through the list and Enter takes one, with a space to go on after. */
export const ChoosingAPage = meta.story({
  ...writing(docOf(line("What we did before: "))),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "What we did before: ");
    await userEvent.keyboard("@bed");
    await list();
    await userEvent.keyboard("{ArrowDown}{Enter}and more");
    await becomes(loaded, "What we did before: <The beds of last year> and more");
    const link = within(await textOf(canvas)).getByRole("link", {
      name: "The beds of last year",
    });
    await expect(link).toHaveAttribute("href", `/pages/${old.id}`);
    await expect(screen.queryByRole("listbox")).toBeNull();
  },
});

/** Before anything is typed: the newest of this Project, and not the Page itself. */
export const JustAnAt = meta.story({
  ...writing(docOf(line("See "))),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "See");
    await userEvent.keyboard(" @");
    await expect(await offered()).toEqual([
      "🪱 Compost",
      "Bedrock under the lawn",
      "🍂 The beds of last year",
      "Bed linen loom-docs",
      "New Page in this Page",
    ]);
    // Escape leaves the letter as it is.
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    await userEvent.keyboard("home");
    await expect(screen.queryByRole("listbox")).toBeNull();
    // Nor does an address of someone open it.
    await userEvent.keyboard(" me@");
    await expect(screen.queryByRole("listbox")).toBeNull();
    await waitFor(() => expect(written(loaded)[0]).toMatch(/@home me@ $/));
  },
});

/** Nothing has these words: a new Page with them, inside this one, while the person writes on. */
export const LinkingANewPage = meta.story({
  ...writing(docOf(line("Look at "))),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Look at ");
    await userEvent.keyboard("@Winter jobs");
    await expect(await offered()).toEqual(["New Page “Winter jobs” in this Page"]);
    await userEvent.keyboard("{Enter}");
    const link = await within(await textOf(canvas)).findByRole("link", { name: "Winter jobs" });
    await userEvent.keyboard("first");
    await becomes(loaded, "Look at <pageLink> first");
    // The person stays in this Page, which has the new one inside it.
    await expect(canvas.getByRole("textbox", { name: "Page title" })).toHaveValue(page.title);
    const pages = (loaded.queryClient as QueryClient).getQueryData(pagesQuery.queryKey)!;
    const made = pages.find(({ title }) => title === "Winter jobs")!;
    await expect(made.parentId).toBe(page.id);
    await expect(link).toHaveAttribute("href", `/pages/${made.id}`);
  },
});

/** An "@" in a sentence: once the words can't be a name any more, the list is gone, and Enter ends the line. */
export const ASentenceWithAnAt = meta.story({
  ...writing(docOf(line("Ask "))),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Ask ");
    await userEvent.keyboard("@Anna about it");
    await expect(await offered()).toEqual(["New Page “Anna about it” in this Page"]);
    await userEvent.keyboard(", she knows the soil.");
    await listIsGone();
    await userEvent.keyboard("{Enter}Then @Anna.{Enter}Or @the one with the shed");
    await listIsGone();
    await userEvent.keyboard("{Enter}");
    await becomes(
      loaded,
      "Ask @Anna about it, she knows the soil.",
      "Then @Anna.",
      "Or @the one with the shed",
      "",
    );
    // As long as a Page has these words, it can be taken.
    await userEvent.keyboard("@the beds of last year");
    await expect((await offered())[0]).toBe("🍂 The beds of last year");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(written(loaded).at(-1)).toBe("<The beds of last year> "));
  },
});

/** Without a connection none can be made: the person is told at once, and what they typed for it stays as words. */
export const NewPageWithoutAConnection = meta.story({
  ...writing(docOf(line("Look at ")), {
    more: (queryClient, loaded) => {
      queryClient.setMutationDefaults(orpc.page.create.mutationKey(), {
        mutationFn: () => Promise.reject(new TypeError("Failed to fetch")),
      });
      serverOf(loaded, page.id).reachable = false;
      useConnection.setState({ open: false });
      return () => {
        serverOf(loaded, page.id).reachable = true;
        window.dispatchEvent(new Event("online"));
      };
    },
  }),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "Look at ");
    // The browser knows it too.
    window.dispatchEvent(new Event("offline"));
    await userEvent.keyboard("@Winter jobs{Enter} first");
    const told = await within(document.body).findByText(
      "Couldn't make the Page: Loom can't be reached",
    );
    await waitFor(() => expect(told).toBeVisible());
    await expect(within(document.body).getByText("What you typed is still there.")).toBeVisible();
    // It stays as long as the pointer is on it.
    await userEvent.hover(told);
    const text = await textOf(canvas);
    await expect(text).toHaveTextContent("Look at @Winter jobs first");
    await expect(await canvas.findByText("Not sent yet, kept on this device")).toBeVisible();
  },
});

/** Once Loom is reached again, those words are sent with the rest. */
export const TheWordsForANewPageAreSent = NewPageWithoutAConnection.extend({
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Look at ");
    await userEvent.keyboard("@Winter jobs{Enter} first");
    await within(document.body).findByText(/^Couldn't make the Page/);
    const text = await textOf(canvas);
    serverOf(loaded, page.id).reachable = true;
    useConnection.setState({ open: true });
    await becomes(loaded, "Look at @Winter jobs first");
    await expect(text).toHaveTextContent("Look at @Winter jobs first");
    toast.dismiss();
    await waitFor(() => expect(screen.queryByText(/^Couldn't make the Page/)).toBeNull());
  },
});

/** With only that line left, which says it can be taken. */
export const OnlyNewPage = meta.story({
  ...writing(docOf(line("Look at "))),
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "Look at ");
    await userEvent.keyboard("@Winter jobs");
    await expect(await offered()).toEqual(["New Page “Winter jobs” in this Page"]);
  },
});

/** In a closed Workspace nothing new can be made: the line says why. */
export const NoNewPageInAClosedWorkspace = meta.story({
  ...writing(docOf(line("Look at ")), { here: { ...page, workspaceId: ids.closed } }),
  play: async ({ canvas, loaded, userEvent }) => {
    await caretAfter(canvas, "Look at ");
    await userEvent.keyboard("@Winter");
    const option = within(await list()).getByRole("option");
    await expect(option).toHaveTextContent("Its Workspace is closed.");
    await userEvent.keyboard("{Enter}");
    await becomes(loaded, "Look at @Winter");
  },
});

/** On a phone. */
export const LinkingAPageOnAPhone = meta.story({
  ...writing(docOf(line("What we did before: "))),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await caretAfter(canvas, "What we did before: ");
    await userEvent.keyboard("@bed");
    const { right } = (await list()).getBoundingClientRect();
    await expect(right).toBeLessThanOrEqual(window.innerWidth);
  },
});

// ---------------------------------------------------------------- links to Pages

const linking = docOf(
  lineWith("The worms are in ", linkTo(compost.id), ", under the lid."),
  bullets(["Water them"]),
);

/** A link shows its Page's icon and name as they are now. */
export const ALinkToAPage = meta.story({
  ...writing(linking),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = within(await textOf(canvas));
    await expect(text.getByRole("link", { name: "Compost" })).toBeVisible();
    // Renamed, given another icon and moved, wherever that was done.
    (loaded.queryClient as QueryClient).setQueryData(pagesQuery.queryKey, (pages) =>
      pages?.map((each) =>
        each.id === compost.id
          ? { ...each, title: "Worm farm", icon: "🌿", parentId: old.id, projectId: "docs" }
          : each,
      ),
    );
    await userEvent.click(await text.findByRole("link", { name: "Worm farm" }));
    await waitFor(() =>
      expect(canvas.getByRole("textbox", { name: "Page title" })).toHaveValue("Worm farm"),
    );
  },
});

/** Its Page is in the Trash: the link says so, and is the same again once that is restored. */
export const ALinkToADeletedPage = meta.story({
  ...writing(docOf(lineWith("Sown in rows, see ", linkTo(beans.id), "."))),
  play: async ({ canvas, loaded, step }) => {
    const text = within(await textOf(canvas));
    const link = await text.findByRole("link", { name: "Beans" });
    await expect(link.parentElement).toHaveTextContent("🫘Beansdeleted");
    const queryClient = loaded.queryClient as QueryClient;
    await step("Restored", async () => {
      queryClient.setQueryData(trashQuery.queryKey, []);
      queryClient.setQueryData(pagesQuery.queryKey, (pages) => [...pages!, beans]);
      await waitFor(() => expect(link.parentElement).not.toHaveTextContent("deleted"));
    });
    await step("Deleted again", async () => {
      queryClient.setQueryData(trashQuery.queryKey, [beansGone]);
      queryClient.setQueryData(pagesQuery.queryKey, (pages) =>
        pages!.filter((each) => each !== beans),
      );
      await waitFor(() => expect(link.parentElement).toHaveTextContent("deleted"));
    });
  },
});

/** Its Page was deleted for good, and its name with it. */
export const ALinkToAPageDeletedForGood = meta.story({
  ...writing(docOf(lineWith("Sown in rows, see ", linkTo(id(9)), "."))),
  play: async ({ canvas }) => {
    const text = within(await textOf(canvas));
    await expect(await text.findByRole("link", { name: "Deleted Page" })).toBeVisible();
  },
});

/** A Page's address, from its "…" or the browser, pasted: the same link. Over words, in their place. */
export const PastingAPagesAddress = meta.story({
  ...writing(docOf(line("Look at"), line("The old ones are here"))),
  play: async ({ canvas, loaded, userEvent }) => {
    const address = `${window.location.origin}/pages/${compost.id}`;
    await caretAfter(canvas, "Look at");
    await userEvent.keyboard(" ");
    await paste(canvas, { "text/plain": address });
    await select(canvas, "here");
    await paste(canvas, { "text/plain": `https://loom.example.ts.net/pages/${old.id}` });
    await becomes(loaded, "Look at <Compost>", "The old ones are <The beds of last year>");
    // Of no Page Loom has, it is a link like any other.
    await caretAfter(canvas, "Look at");
    await paste(canvas, { "text/plain": `https://loom.example/pages/${id(9)}` });
    await waitFor(() => expect(written(loaded)[0]).toContain(`](https://loom.example/pages/`));
  },
});

/** "Copy link" in the Page's "…". */
export const CopyingAPagesLink = meta.story({
  ...writing(linking),
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    const wrote = await wroteToClipboard(async () => {
      await userEvent.click(
        within(canvas.getAllByRole("banner")[0]!).getByRole("button", { name: /^More for/ }),
      );
      await userEvent.click(await screen.findByRole("menuitem", { name: "Copy link" }));
      await waitFor(() => expect(screen.getByText("Link copied")).toBeVisible());
    });
    await expect(wrote).toBe(`${window.location.origin}/pages/${page.id}`);
  },
});

/** Copied out of the Page, a link is its Page's name; within Loom it stays the link. */
export const CopyingALink = meta.story({
  ...writing(linking),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await textOf(canvas));
    await userEvent.keyboard("{Control>}a{/Control}");
    const taken = await copied(canvas);
    await expect(taken.getData("text/plain")).toContain("The worms are in Compost, under the lid.");
    const html = taken.getData("text/html");
    await expect(html).toContain(`href="${window.location.origin}/pages/${compost.id}"`);
    await expect(html).toContain(">Compost</a>");
    await userEvent.keyboard("{Backspace}");
    await paste(canvas, { "text/html": html, "text/plain": taken.getData("text/plain") });
    await becomes(loaded, "The worms are in <Compost>, under the lid.", "Water them");
  },
});

const withAnOldVersion = {
  ...writing(linking, {
    more: (queryClient, loaded) =>
      seedHistory(queryClient, page, serverOf(loaded, page.id), [
        {
          at: new Date(2026, 11, 9, 18, 40),
          content: {
            title: page.title,
            doc: docOf(
              lineWith("Ask in ", linkTo(compost.id), ", not in ", linkTo(beans.id), "."),
              linked("Or read ", "the guide", "https://garden.example/guide"),
            ),
          },
        },
        {
          at: new Date(2026, 11, 14, 9, 5),
          content: { title: page.title, doc: serverOf(loaded, page.id).doc.toJSON() },
        },
      ]),
  }),
};
async function openTheOldVersion(
  canvas: Canvas,
  userEvent: { click: (element: Element) => Promise<void> },
) {
  await textOf(canvas);
  await userEvent.click(
    within(canvas.getAllByRole("banner")[0]!).getByRole("button", { name: /^More for/ }),
  );
  await userEvent.click(await screen.findByRole("menuitem", { name: "History" }));
  const history = within(await canvas.findByRole("complementary", { name: "History" }));
  await userEvent.click(await history.findByRole("button", { name: /18:40|6:40/ }));
  return within(await canvas.findByRole("region", { name: "An old Version" }));
}

/** An old Version has its links too, which lead to the Pages as they are now. */
export const LinksInAnOldVersion = meta.story({
  ...withAnOldVersion,
  play: async ({ canvas, userEvent }) => {
    const version = await openTheOldVersion(canvas, userEvent);
    await expect(await version.findByRole("link", { name: "Beans" })).toBeVisible();
    await expect(version.getByRole("link", { name: "the guide" })).toHaveAttribute(
      "target",
      "_blank",
    );
    await expect(version.getByRole("link", { name: "Compost" })).toHaveAttribute(
      "href",
      `/pages/${compost.id}`,
    );
  },
});

/** There a website's card shows the address and copies it, and changes nothing. Esc closes the card first. */
export const AWebsitesCardInAnOldVersion = meta.story({
  ...withAnOldVersion,
  play: async ({ canvas, userEvent }) => {
    const version = await openTheOldVersion(canvas, userEvent);
    const link = await version.findByRole("link", { name: "the guide" });
    await userEvent.hover(link);
    await expect(
      within(await card(canvas))
        .getAllByRole("button")
        .map((each) => each.textContent),
    ).toEqual(["Copy"]);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(canvas.queryByRole("group", { name: "Link" })).toBeNull());
    await expect(canvas.getByRole("region", { name: "An old Version" })).toBeVisible();
    await userEvent.unhover(link);
    await userEvent.hover(link);
    await expect(within(await card(canvas)).getByText("garden.example/guide")).toBeVisible();
  },
});

/** Find in Page finds a link by the name it shows. */
export const FindingALink = meta.story({
  ...writing(linking),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await textOf(canvas));
    await userEvent.keyboard("{Control>}f{/Control}");
    await userEvent.type(await screen.findByRole("textbox", { name: "Find in Page" }), "compost");
    const found = within(screen.getByRole("search", { name: "Find in Page" }));
    await waitFor(() => expect(found.getByRole("status")).toHaveTextContent("1 of 1"));
  },
});

// ---------------------------------------------------------------- links to websites

const guide = docOf(linked("Beans are in ", "the guide", "https://garden.example/guide?after=may"));

/** A click opens it, beside Loom or in the browser. */
export const ALinkToAWebsite = meta.story({
  ...writing(guide),
  play: async ({ canvas, userEvent }) => {
    const open = spyOn(window, "open").mockReturnValue(null);
    try {
      const text = within(await textOf(canvas));
      const link = text.getByRole("link", { name: "the guide" });
      const { left, top } = link.getBoundingClientRect();
      // The editor asks where the click was.
      await userEvent.pointer({
        keys: "[MouseLeft]",
        target: link,
        coords: { clientX: left + 9, clientY: top + 9 },
      });
      await expect(open).toHaveBeenCalledWith(
        "https://garden.example/guide?after=may",
        "_blank",
        "noopener",
      );
    } finally {
      open.mockRestore();
    }
  },
});

/** Resting on it shows where it leads, with Copy, Edit and Remove. */
export const AWebsitesCard = meta.story({
  ...writing(guide),
  play: async ({ canvas, userEvent }) => {
    const link = within(await textOf(canvas)).getByRole("link", { name: "the guide" });
    await userEvent.hover(link);
    const shown = within(await card(canvas));
    await expect(shown.getByText("garden.example/guide?after=may")).toBeVisible();
    await expect(shown.getAllByRole("button").map((each) => each.textContent)).toEqual([
      "Copy",
      "Edit",
      "Remove",
    ]);
    const wrote = await wroteToClipboard(async () => {
      await userEvent.click(shown.getByRole("button", { name: "Copy" }));
    });
    await expect(wrote).toBe("https://garden.example/guide?after=may");
    await expect(await card(canvas)).toBeVisible();
  },
});

/** On the window's last line the card is over the link. */
export const AWebsitesCardAtTheEdge = meta.story({
  ...writing(
    docOf(
      ...Array.from({ length: 20 }, (_, index) => line(`Row ${index + 1} is sown.`)),
      linked("Beans are in ", "the guide", "https://garden.example/guide"),
      ...Array.from({ length: 20 }, (_, index) => line(`Row ${index + 21} is sown.`)),
    ),
  ),
  play: async ({ canvas, userEvent }) => {
    const link = within(await textOf(canvas)).getByRole("link", { name: "the guide" });
    canvas.getByRole("main").scrollTop +=
      link.getBoundingClientRect().bottom - seen(canvas).bottom + 8;
    await userEvent.hover(link);
    await isSeen(canvas, await card(canvas));
    const { bottom } = (await card(canvas)).getBoundingClientRect();
    await expect(bottom).toBeLessThanOrEqual(link.getBoundingClientRect().top);
  },
});

/** Selected words have the bar, and no card with it. Esc closes a card that is only rested on. */
export const TheCardMakesWayForTheBar = meta.story({
  ...writing(guide),
  play: async ({ canvas, userEvent }) => {
    const link = within(await textOf(canvas)).getByRole("link", { name: "the guide" });
    const noCard = () =>
      waitFor(() => expect(canvas.queryByRole("group", { name: "Link" })).toBeNull());
    await caretAfter(canvas, "Beans");
    await userEvent.hover(link);
    await card(canvas);
    await userEvent.keyboard("{Escape}");
    await noCard();
    // It was for the card alone: the block isn't marked by it.
    await userEvent.keyboard(" ");
    await waitFor(async () => expect(await textOf(canvas)).toHaveTextContent("Beans are in"));
    await userEvent.unhover(link);
    await userEvent.hover(link);
    await card(canvas);
    await select(canvas, "the guide");
    await bar(canvas);
    await noCard();
    await userEvent.unhover(link);
    await userEvent.hover(link);
    // Longer than the pointer has to rest.
    await new Promise((resolve) => setTimeout(resolve, 600));
    await noCard();
  },
});

/** The address in the card, being edited. */
export const EditingAWebsitesCard = meta.story({
  ...writing(guide),
  play: async ({ canvas, userEvent }) => {
    const link = within(await textOf(canvas)).getByRole("link", { name: "the guide" });
    await userEvent.hover(link);
    await userEvent.click(within(await card(canvas)).getByRole("button", { name: "Edit" }));
    const address = await canvas.findByRole("textbox", { name: "Address" });
    await waitFor(() => expect(address).toHaveFocus());
    await expect(address).toHaveValue("https://garden.example/guide?after=may");
  },
});

/** Edited, and taken away: the words stay. */
export const ChangingAWebsitesLink = meta.story({
  ...writing(guide),
  play: async ({ canvas, loaded, userEvent }) => {
    const link = () => canvas.findByRole("link", { name: "the guide" });
    const press = async (name: string) =>
      userEvent.click(within(await card(canvas)).getByRole("button", { name }));
    await userEvent.hover(await link());
    await press("Edit");
    const address = await canvas.findByRole("textbox", { name: "Address" });
    await userEvent.clear(address);
    await userEvent.type(address, "javascript:alert(1){Enter}");
    await expect(await canvas.findByRole("alert")).toHaveTextContent("That isn't an address.");
    await userEvent.clear(address);
    await userEvent.type(address, "beans.example{Enter}");
    await becomes(loaded, "Beans are in [the guide](https://beans.example/)");
    await waitFor(async () => expect(await textOf(canvas)).toHaveFocus());
    await waitFor(() => expect(canvas.queryByRole("group", { name: "Link" })).toBeNull());

    await userEvent.unhover(await link());
    await userEvent.hover(await link());
    await press("Remove");
    await becomes(loaded, "Beans are in the guide");
    await expect(canvas.queryByRole("group", { name: "Link" })).toBeNull();
  },
});

/** Ctrl+K asks for the address of the selected words; in no words it is Search. */
export const LinkingWords = meta.story({
  ...writing(docOf(line("Read the guide first."))),
  play: async ({ canvas, loaded, userEvent }) => {
    await select(canvas, "the guide");
    await bar(canvas);
    await userEvent.keyboard("{Control>}k{/Control}");
    const address = await canvas.findByRole("textbox", { name: "Address" });
    await waitFor(() => expect(address).toHaveFocus());
    await userEvent.keyboard("{Escape}");
    await waitFor(async () => expect(await textOf(canvas)).toHaveFocus());
    await becomes(loaded, "Read the guide first.");

    await userEvent.click(within(await bar(canvas)).getByRole("button", { name: "Link" }));
    await userEvent.type(
      await canvas.findByRole("textbox", { name: "Address" }),
      "garden.example/guide{Enter}",
    );
    await becomes(loaded, "Read [the guide](https://garden.example/guide) first.");
    await expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull();

    await waitFor(async () => expect(await textOf(canvas)).toHaveFocus());
    await caretAfter(canvas, " first.");
    await userEvent.keyboard("{Control>}k{/Control}");
    await expect(await screen.findByRole("dialog", { name: "Search" })).toBeVisible();
  },
});

/** No link leads there, and it says so. */
export const AWrongAddress = meta.story({
  ...writing(docOf(line("Read the guide first."))),
  play: async ({ canvas, userEvent }) => {
    await select(canvas, "the guide");
    await userEvent.click(within(await bar(canvas)).getByRole("button", { name: "Link" }));
    await userEvent.type(
      await canvas.findByRole("textbox", { name: "Address" }),
      "see the shed{Enter}",
    );
    await expect(await canvas.findByRole("alert")).toHaveTextContent("That isn't an address.");
  },
});

/** An address pasted over words makes them the link. */
export const PastingAnAddressOverWords = meta.story({
  ...writing(docOf(line("Read the guide first."))),
  play: async ({ canvas, loaded }) => {
    await select(canvas, "the guide");
    await paste(canvas, { "text/plain": "https://garden.example/guide" });
    await becomes(loaded, "Read [the guide](https://garden.example/guide) first.");
    // What no link may lead to replaces them, as words do.
    await select(canvas, "first");
    await paste(canvas, { "text/plain": "javascript:alert(1)" });
    await becomes(loaded, "Read [the guide](https://garden.example/guide) javascript:alert(1).");
  },
});

// ---------------------------------------------------------------- "Linked from"

const links = { linksTo: [page.id] };
const linkers = [{ ...compost, ...links }, { ...old, ...links }, { ...linen, ...links }, bedrock];

/** At the end of a Page, folded shut: the Pages that link to it, without itself. */
export const LinkedFrom = meta.story({
  ...writing(plain, { pages: linkers, here: { ...page, ...links } }),
  play: async ({ canvas }) => {
    const summary = await canvas.findByText("Linked from 3 Pages");
    await expect(summary.closest("details")).not.toHaveAttribute("open");
  },
});

/** Unfolded. */
export const LinkedFromOpen = meta.story({
  ...writing(plain, { pages: linkers }),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(await canvas.findByText("Linked from 3 Pages"));
    const names = () =>
      within(canvas.getByRole("list", { name: /^Linked from/ }))
        .getAllByRole("link")
        .map((link) => link.textContent);
    await expect(names()).toEqual(["Bed linen", "🪱Compost", "🍂The beds of last year"]);
    // One goes to the Trash.
    (loaded.queryClient as QueryClient).setQueryData(pagesQuery.queryKey, (pages) =>
      pages!.filter(({ id: each }) => each !== compost.id),
    );
    await canvas.findByText("Linked from 2 Pages");
    await expect(names()).toEqual(["Bed linen", "🍂The beds of last year"]);
  },
});
