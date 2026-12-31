import { expect, screen, waitFor, within } from "storybook/test";
import {
  caretIn,
  openMenu,
  outline,
  serverOf,
  textOf,
  titleOf,
  writingOn,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { ids } from "../../.storybook/sidebar-data.ts";
import {
  bullets,
  checklist,
  divider,
  docOf,
  heading,
  line,
  pageIds,
  samplePage,
  table,
} from "./page-samples.ts";

// Blocks that leave a Page: they become a Page inside it, a table becomes a Database there,
// or they go to the end of another.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage(pageIds.plan, "Beds for next year", 50);
/** One that `writingOn` has beside it. */
const readingList = "9a000000-0000-4000-8000-0000000000aa";

const beds = docOf(
  heading(1, "Along the fence"),
  line("Beans need something to climb."),
  bullets(["Runner beans", bullets(["Two rows"], ["Sown in May"])], ["Peas, the early ones"]),
  divider,
  checklist(["Order seeds", false], ["Mend the fence", true]),
);

const becomes = (loaded: Loaded, id: string, ...expected: string[]) =>
  waitFor(() => expect(outline(serverOf(loaded, id).doc)).toBe(expected.join("\n")));

interface Hands {
  keyboard: (keys: string) => Promise<void>;
  click: (at: Element) => Promise<void>;
}

/** Marks the block that starts with these words, and as many more below it. */
async function mark(canvas: Canvas, { keyboard }: Hands, start: string, more = 0): Promise<void> {
  const text = await textOf(canvas);
  const words = await within(text).findByText((_, each) =>
    Boolean(each && /^(P|H\d)$/.test(each.tagName) && (each.textContent ?? "").startsWith(start)),
  );
  caretIn(words, 1);
  await keyboard("{Escape}");
  if (more > 0) await keyboard(`{Shift>}{ArrowDown>${more}/}{/Shift}`);
  await waitFor(() => expect(text.querySelector("[data-marked]")).not.toBeNull());
}

const item = (name: string | RegExp) => screen.findByRole("menuitem", { name });

/** Turns the marked blocks into a Page, from their menu. */
async function turnIntoPage({ keyboard, click }: Hands): Promise<void> {
  await keyboard("{Enter}");
  await item("Turn into");
  await keyboard("{ArrowDown}{ArrowRight}");
  await click(await item("Page"));
}

/** Asks where the marked blocks go, from their menu. */
async function askWhere({ keyboard, click }: Hands, name = "Move to…"): Promise<void> {
  await keyboard("{Enter}");
  await click(await item(name));
}
const dialog = async (name = "Move this to…") =>
  within(await screen.findByRole("dialog", { name }));

// ---------------------------------------------------------------- a Page of its own

/** An item becomes a Page with what was in it, and a link stays in its place in the list. */
export const TurnedIntoAPage = meta.story({
  ...writingOn(page, beds),
  play: async ({ canvas, loaded, userEvent }) => {
    await mark(canvas, userEvent, "Runner beans");
    await turnIntoPage(userEvent);
    await screen.findByText("“Runner beans” is a Page now");
    await becomes(
      loaded,
      page.id,
      "# Along the fence",
      "Beans need something to climb.",
      "-",
      "- Peas, the early ones",
      "---",
      "[ ] Order seeds",
      "[x] Mend the fence",
    );
    const text = within(await textOf(canvas));
    const link = await text.findByRole("link", { name: "Runner beans" });
    await expect(link).toBeVisible();
    // The person did it, so nothing is tinted as if it came from elsewhere.
    await expect(document.querySelector("[data-arrived]")).toBeNull();
    await expect(await textOf(canvas)).toHaveFocus();
    // `Ctrl+Z` takes it back, as "Undo" does.
    await userEvent.keyboard("{Control>}z{/Control}");
    await waitFor(() => expect(outline(serverOf(loaded, page.id).doc)).toContain("  - Two rows"));
  },
});

/** Several blocks become one Page: the first line is its title, the others its text. */
export const SeveralBlocksAsOnePage = meta.story({
  ...writingOn(page, beds),
  play: async ({ canvas, loaded, userEvent }) => {
    await mark(canvas, userEvent, "Along the fence", 2);
    await turnIntoPage(userEvent);
    await screen.findByText("“Along the fence” is a Page now");
    const text = within(await textOf(canvas));
    const link = await text.findByRole<HTMLAnchorElement>("link", { name: "Along the fence" });
    await userEvent.click(link);
    await waitFor(async () => expect(await titleOf(canvas)).toHaveValue("Along the fence"));
    const opened = await textOf(canvas);
    await expect(await within(opened).findByText("Two rows")).toBeVisible();
    await expect(within(opened).getByText("Beans need something to climb.")).toBeVisible();
    await expect(serverOf(loaded, page.id).text).not.toContain("Two rows");
  },
});

/** "/page" makes an empty Page inside this one, with a link to it here, and opens it at its title. */
export const ANewPageFromTheList = meta.story({
  ...writingOn(page, docOf(line("Beans"), line(""))),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    text.focus();
    document.getSelection()!.collapse(text.lastElementChild, 0);
    await userEvent.keyboard("/page");
    const list = await screen.findByRole("listbox", { name: "Add a block" });
    await expect(within(list).getAllByRole("option")[0]).toHaveTextContent("Page");
    await userEvent.keyboard("{Enter}");
    await waitFor(async () => {
      const title = await titleOf(canvas);
      await expect(title).toHaveValue("");
      await expect(title).toHaveFocus();
    });
    await waitFor(() =>
      expect(serverOf(loaded, page.id).doc.child(1).firstChild?.type.name).toBe("pageLink"),
    );
  },
});

const closed = samplePage(pageIds.plan, "Beds for next year", 50, { workspaceId: ids.closed });

/** In a closed Workspace nothing new can be made: "/" and "Turn into" say why. */
export const NoPageInAClosedWorkspace = meta.story({
  ...writingOn(closed, docOf(line("Beans"), line(""))),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    text.focus();
    document.getSelection()!.collapse(text.lastElementChild, 0);
    await userEvent.keyboard("/page");
    const list = await screen.findByRole("listbox", { name: "Add a block" });
    await expect(within(list).getAllByRole("option")[0]).toHaveTextContent(
      "Its Workspace is closed.",
    );
    await userEvent.keyboard("{Enter}{Escape}{Backspace>5/}");
    await becomes(loaded, page.id, "Beans", "");
    await mark(canvas, userEvent, "Beans");
    await userEvent.keyboard("{Enter}");
    await item("Turn into");
    await userEvent.keyboard("{ArrowDown}{ArrowRight}");
    const choice = await item(/^Page/);
    await expect(choice).toHaveTextContent("Its Workspace is closed.");
    await expect(choice).toHaveAttribute("aria-disabled", "true");
  },
});

// ---------------------------------------------------------------- to another Page

/** "Move to…" asks which Page: those changed last first, and rows once they are searched for. */
export const WhereTo = meta.story({
  ...writingOn(page, beds),
  play: async ({ canvas, userEvent }) => {
    await mark(canvas, userEvent, "Runner beans");
    await askWhere(userEvent);
    const where = await dialog();
    await expect(where.getByRole("combobox")).toHaveFocus();
    // Not the Page they are in.
    await expect(where.getAllByRole("option").map(({ textContent }) => textContent)).toEqual([
      expect.stringContaining("Reading list"),
    ]);
  },
});

/** They go to the end of that Page and are gone here, until Undo. */
export const Moved = meta.story({
  ...writingOn(page, beds),
  play: async ({ canvas, loaded, userEvent }) => {
    await becomes(loaded, readingList, "");
    await mark(canvas, userEvent, "Order seeds", 1);
    await askWhere(userEvent);
    await dialog();
    await userEvent.keyboard("reading{Enter}");
    await screen.findByText("Moved to “Reading list”");
    await becomes(
      loaded,
      page.id,
      "# Along the fence",
      "Beans need something to climb.",
      "- Runner beans",
      "  - Two rows",
      "  - Sown in May",
      "- Peas, the early ones",
      "---",
    );
    await becomes(loaded, readingList, "[ ] Order seeds", "[x] Mend the fence", "");
    await waitFor(async () => expect(await textOf(canvas)).toHaveFocus());
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(outline(serverOf(loaded, page.id).doc)).toContain("[ ] Order seeds"),
    );
    await becomes(loaded, readingList, "");
  },
});

/** Put away, it leaves everything as it was, and the block as it was marked. */
export const NowhereAfterAll = meta.story({
  ...writingOn(page, beds),
  play: async ({ canvas, loaded, userEvent }) => {
    await mark(canvas, userEvent, "Runner beans");
    await askWhere(userEvent);
    const where = await dialog();
    await userEvent.keyboard("compost");
    await expect(where.getByRole("option")).toHaveTextContent("No Page by that name.");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(async () => expect(await textOf(canvas)).toHaveFocus());
    await expect(outline(serverOf(loaded, page.id).doc)).toContain("- Runner beans");
  },
});

/** Nothing leaves the Page while Loom can't be reached, and that is said. */
export const CouldNotBeMoved = meta.story({
  ...writingOn(page, beds),
  play: async ({ canvas, loaded, userEvent }) => {
    await mark(canvas, userEvent, "Runner beans");
    await askWhere(userEvent);
    await dialog();
    serverOf(loaded, page.id).reachable = false;
    await userEvent.keyboard("{Enter}");
    await screen.findByText("Couldn't move this. It is still here.");
    const text = within(await textOf(canvas));
    await expect(text.getByText("Runner beans")).toBeVisible();
    await expect(serverOf(loaded, readingList).text).toBe("");
  },
});

/** The dialog in German. */
export const WhereToInGerman = meta.story({
  ...writingOn(page, beds),
  globals: { language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await mark(canvas, userEvent, "Runner beans");
    await askWhere(userEvent, "Verschieben nach …");
    const where = await dialog("Verschieben nach …");
    await expect(where.getByRole("combobox")).toHaveAttribute("aria-label", "Seiten durchsuchen");
  },
});

// ---------------------------------------------------------------- a table as a Database

const sowing = docOf(
  heading(1, "Sowing"),
  table(
    ["Bed", "Sown", "Seeds"],
    ["Beans", "2027-05-12", "40"],
    ["Peas", "2027-03-20", "120"],
    ["Mint", "", "15"],
  ),
  line("Water them in the evening."),
);
const intoDatabase = /^Turn into a Database/;

/**
 * A table becomes a Database called as the heading over it, a row for each of its rows and
 * Properties of the type their column holds. A View of it stands where the table was.
 */
export const ATableTurnedIntoADatabase = meta.story({
  ...writingOn(page, sowing),
  play: async ({ canvas, loaded, userEvent }) => {
    await openMenu(canvas, "Peas");
    await userEvent.click(await item(intoDatabase));
    await screen.findByText("“Sowing” is a Database now");
    const { doc } = serverOf(loaded, page.id);
    await expect(doc.children.map(({ type }) => type.name)).toEqual([
      "heading",
      "view",
      "paragraph",
    ]);
    const text = within(await textOf(canvas));
    const columns = await text.findAllByRole("columnheader");
    await expect(columns.map((each) => each.textContent).slice(0, 3)).toEqual([
      expect.stringContaining("Bed"),
      expect.stringContaining("Sown"),
      expect.stringContaining("Seeds"),
    ]);
    await expect(await text.findByText("Peas")).toBeVisible();
    await waitFor(() => expect(screen.getByRole("button", { name: "Undo" })).toBeVisible());
  },
});

/** In a closed Workspace nothing new can be made, and the menu says so. */
export const NoDatabaseInAClosedWorkspace = meta.story({
  ...writingOn(closed, sowing),
  play: async ({ canvas }) => {
    await openMenu(canvas, "Peas");
    const entry = await item(intoDatabase);
    await expect(entry).toHaveAttribute("aria-disabled", "true");
    await expect(entry).toHaveTextContent("Its Workspace is closed.");
  },
});

/** The table stays as it is while Loom can't be reached, and that is said. */
export const NoDatabaseMade = meta.story({
  ...writingOn(page, sowing),
  play: async ({ canvas, loaded, userEvent }) => {
    await openMenu(canvas, "Peas");
    serverOf(loaded, page.id).reachable = false;
    await userEvent.click(await item(intoDatabase));
    await screen.findByText("Couldn't make a Database of this. The table is still here.");
    await expect(within(await textOf(canvas)).getByText("Peas")).toBeVisible();
    await expect(canvas.queryByText("1 Page inside")).toBeNull();
  },
});

/** On a phone it is among what can be done to the table. */
export const ADatabaseOnAPhone = meta.story({
  ...writingOn(page, sowing),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas, loaded, userEvent }) => {
    caretIn(await within(await textOf(canvas)).findByText("Peas"), 1);
    await userEvent.click(await canvas.findByRole("button", { name: "This block" }));
    await userEvent.click(await canvas.findByRole("button", { name: intoDatabase }));
    await screen.findByText("“Sowing” is a Database now");
    await expect(serverOf(loaded, page.id).doc.child(1).type.name).toBe("view");
  },
});

/** On a phone both are among what can be done to the block. */
export const OnAPhone = meta.story({
  ...writingOn(page, beds),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas, loaded, userEvent }) => {
    const words = await within(await textOf(canvas)).findByText("Peas, the early ones");
    caretIn(words, 1);
    await userEvent.click(await canvas.findByRole("button", { name: "This block" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Move to…" }));
    const where = await dialog();
    await userEvent.click(await where.findByRole("option", { name: /^Reading list/ }));
    await screen.findByText("Moved to “Reading list”");
    await becomes(loaded, readingList, "- Peas, the early ones", "");
    await expect(serverOf(loaded, page.id).text).not.toContain("Peas");
  },
});
