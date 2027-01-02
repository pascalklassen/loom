import type { FavouriteInput, Project, Settings } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { settling } from "@loom/ui/lib/motion";
import {
  expect,
  fireEvent,
  fn,
  screen,
  waitFor,
  within,
  type UserEventObject,
} from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import { drag, pointer, whileHeld } from "../../.storybook/pointer.ts";
import preview from "../../.storybook/preview.tsx";
import { sampleBackups, sampleProjects } from "../../.storybook/story-data.ts";
import { backupsQuery } from "../backups/backups-query.ts";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { chats, ids, seedFifteen, seedSidebar } from "../../.storybook/sidebar-data.ts";
import { orpc } from "../rpc/client.ts";
import { settingsQuery } from "../settings/settings-query.ts";
import { useSidebar } from "./sidebar-store.ts";
import { step } from "./trail.ts";

// The sidebar in the whole app, beside a page: where the person is marks a row,
// and a row opens its page.

const at = (id: string) => `/projects/loom/workspaces/${id}`;

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
  beforeEach: seeded(seedSidebar),
});

/**
 * Radix hides the page behind an open right-click menu from screen readers and
 * keeps the focus in the menu, so what is left in that page can't be reached.
 */
const underAMenu = {
  a11y: { config: { rules: [{ id: "aria-hidden-focus", enabled: false }] } },
};

/** An idle Workspace with several chats, whose title doesn't fit. */
const chattyWorkspace = "Make the checkout faster when the repository holds thousands of files";

type Canvas = ReturnType<typeof within>;
const sidebar = async (canvas: Canvas) =>
  within(await canvas.findByRole("navigation", { name: "Sidebar" }));
/** The rows under a row, by what they are called. */
const under = (canvas: Canvas, title: string) =>
  within(canvas.getByRole("list", { name: `In ${title}` }));
const names = (list: Canvas) => list.getAllByRole("link").map((link: HTMLElement) => link.title);

/**
 * Two Projects and what they hold: the open Workspaces, the three newest Chats,
 * the way to the rest, and the code.
 */
export const TwoProjects = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: seeded((queryClient) =>
    queryClient.setQueryData(projectsQuery.queryKey, sampleProjects),
  ),
  play: async ({ canvas }) => {
    const nav = await sidebar(canvas);
    // From the top: New, Search, Home, the Inbox with its count, the Projects; Settings stays below.
    await expect(nav.getByRole("button", { name: "New" })).toBeVisible();
    await expect(nav.getByRole("button", { name: /^Search/ })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Home" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Inbox (2 waiting)" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Settings" })).toBeVisible();
    await expect(names(under(nav, "loom-reimagined"))).toEqual([
      // A new Workspace goes on top.
      "Add a Linux build",
      "Rewrite the README",
      "Make the app fit a phone",
      "Rename the Chat page",
      "Make the checkout faster when the repository holds thousands of files",
      "Split the server entry",
      ...chats.slice(0, 3).map((chat) => chat.title),
      "All chats",
      "Code",
    ]);
    await expect(names(under(nav, "loom-docs"))).toEqual(["Read the sidebar code", "Code"]);
    // The current Project is the heavier one.
    const weight = (name: string) =>
      getComputedStyle(within(nav.getByRole("link", { name })).getByText(name)).fontWeight;
    await expect([weight("loom-reimagined"), weight("loom-docs")]).toEqual(["500", "400"]);
    // The place itself is the page; its row is marked.
    await expect(nav.getByRole("link", { name: "loom-reimagined" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  },
});

/** A late second copy of the backups is one of the things the Inbox counts. */
export const ALateCopyCounts = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: seeded((queryClient) =>
    queryClient.setQueryData(backupsQuery.queryKey, {
      ...sampleBackups,
      secondCopy: { ...sampleBackups.secondCopy!, problem: "The disk is full.", lateDays: 9 },
    }),
  ),
  play: async ({ canvas }) => {
    const nav = await sidebar(canvas);
    await expect(nav.getByRole("link", { name: "Inbox (3 waiting)" })).toBeVisible();
  },
});

/** Fifteen Projects, folded but for the one the person is in, still read at a glance. */
export const FifteenProjects = meta.story({
  ...appAt("/projects/tide"),
  beforeEach: seeded(seedFifteen),
  play: async ({ canvas, userEvent }) => {
    const nav = await sidebar(canvas);
    await userEvent.click(nav.getByRole("button", { name: "Collapse all" }));
    await expect(nav.queryByRole("list", { name: /^In / })).toBeNull();
    await userEvent.click(nav.getByRole("button", { name: "Unfold tide" }));
    await expect(names(under(nav, "tide"))).toHaveLength(7);
    await expect(nav.getByRole("link", { name: "tide" })).toBeVisible();
  },
});

/** More than fits: a line over Settings says that the tree goes on below it. */
export const MoreThanFits = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: seeded(seedFifteen),
  play: async ({ canvas }) => {
    const nav = await sidebar(canvas);
    const settings = nav.getByRole("link", { name: "Settings" }).parentElement!;
    await waitFor(() => expect(settings).toHaveAttribute("data-more"));
    const last = nav.getAllByRole("link", { name: "Code" }).at(-1)!;
    last.scrollIntoView({ block: "end" });
    nav.getByRole("list", { name: "Projects" }).parentElement!.scrollTop += 100;
    await waitFor(() => expect(settings).not.toHaveAttribute("data-more"));
    nav.getByRole("list", { name: "Projects" }).parentElement!.scrollTop = 0;
    await waitFor(() => expect(settings).toHaveAttribute("data-more"));
  },
});

/** Each state of a Workspace ends its row in a mark of its own shape. */
export const AWorkspaceInEachState = meta.story({
  ...appAt("/projects/docs"),
  play: async ({ canvas }) => {
    const rows = under(await sidebar(canvas), "loom-reimagined");
    const mark = (title: RegExp) =>
      within(rows.getByRole("link", { name: title }).closest("li")!).queryByRole("img");
    await expect(mark(/^Rewrite the README/)).toHaveAccessibleName("Needs you");
    await expect(mark(/^Make the app/)).toHaveAccessibleName("Working");
    await expect(mark(/^Rename the Chat page/)).toHaveAccessibleName("Ready to land");
    await expect(mark(/^Add a Linux build/)).toHaveAccessibleName("Running setup");
    await expect(mark(/^Split the server entry/)).toHaveAccessibleName("Setup failed");
    // Nothing waits, nothing works: quiet.
    await expect(mark(/^Make the checkout faster/)).toBeNull();
  },
});

/** A Workspace's further chats are under it; its current one is its own page. */
export const AWorkspaceUnfolded = meta.story({
  ...appAt(at(ids.chats)),
  play: async ({ canvas, userEvent }) => {
    const nav = await sidebar(canvas);
    const title = chattyWorkspace;
    await expect(nav.getByRole("link", { name: title })).toHaveAttribute("aria-current", "page");
    await userEvent.click(nav.getByRole("button", { name: `Unfold ${title}` }));
    await expect(names(under(nav, title))).toEqual(["A chat", "A chat", "Code"]);
  },
});

/** A row shows "…" and "+" under the pointer, and when it has the focus; Tab goes on to them. */
export const ARowsButtons = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas, userEvent }) => {
    const nav = await sidebar(canvas);
    const more = nav.getByRole("button", { name: "More for Rewrite the README" });
    await expect(more).not.toBeVisible();
    nav.getByRole("link", { name: "Rewrite the README" }).focus();
    await expect(more).toBeVisible();
    await userEvent.tab();
    await expect(more).toHaveFocus();
    await userEvent.tab();
    await expect(nav.getByRole("button", { name: "New in Rewrite the README" })).toHaveFocus();
    // "…" is at the same place in a row that ends in a mark and in one that doesn't.
    const place = (title: string) => {
      nav.getByRole("link", { name: title }).focus();
      return nav.getByRole("button", { name: `More for ${title}` }).getBoundingClientRect().left;
    };
    await expect(place("Explain the live stream")).toBe(place("Tidy the README"));
    await expect(place(chattyWorkspace)).toBe(place("Rename the Chat page"));
    // "+" ends the row, as near to its end as to its top, also after a mark.
    const add = nav.getByRole("button", { name: "New in Rewrite the README" });
    add.focus();
    const button = add.getBoundingClientRect();
    const row = nav
      .getByRole("link", { name: "Rewrite the README" })
      .parentElement!.getBoundingClientRect();
    await expect(Math.abs(row.right - button.right - (button.top - row.top))).toBeLessThan(2);
  },
});

const docs = appAt("/projects/docs");
/** What is under a row keeps its look while the room closes; nothing finds it any more. */
export const ARowMovesAsItFolds = meta.story({
  ...docs,
  parameters: { ...docs.parameters, moves: true },
  play: async ({ canvas, userEvent }) => {
    const nav = await sidebar(canvas);
    const topOf = () => nav.getByRole("link", { name: "loom-docs" }).getBoundingClientRect().top;
    const open = topOf();
    await userEvent.click(nav.getByRole("button", { name: "Fold loom-reimagined" }));
    await expect(nav.queryByRole("list", { name: "In loom-reimagined" })).toBeNull();
    await settling(document.body);
    await expect(topOf()).toBeLessThan(open - 100);
    await userEvent.click(nav.getByRole("button", { name: "Unfold loom-reimagined" }));
    await expect(topOf()).toBeLessThan(open);
    await settling(document.body);
    await expect(topOf()).toBe(open);
  },
});

/**
 * The whole start of a row, up to its icon, folds it, and its name only opens it. A row
 * with nothing to fold opens from its start too.
 */
export const TheArrowOfARow = meta.story({
  ...appAt("/projects/docs"),
  play: async ({ canvas, userEvent }) => {
    const nav = await sidebar(canvas);
    const link = nav.getByRole("link", { name: "loom-reimagined" });
    const row = link.parentElement!.getBoundingClientRect();
    const arrow = nav.getByRole("button", { name: "Fold loom-reimagined" });
    for (const y of [row.top + 1, row.bottom - 1]) {
      for (const x of [row.left + 10, link.getBoundingClientRect().left - 1]) {
        await expect(arrow).toContainElement(document.elementFromPoint(x, y) as HTMLElement);
      }
    }
    await userEvent.click(arrow);
    await expect(link).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(nav.getByRole("button", { name: "Unfold loom-reimagined" }));
    await userEvent.click(link);
    await waitFor(() => expect(link).toHaveAttribute("aria-current", "page"));
    await userEvent.click(link);
    await expect(link).toHaveAttribute("aria-expanded", "true");
    const code = under(nav, "loom-reimagined").getByRole("link", { name: "Code" });
    const { left, top, height } = code.parentElement!.getBoundingClientRect();
    await expect(document.elementFromPoint(left + 10, top + height / 2)).toBe(code);
  },
});

/** A Workspace's "+" makes a Page or a chat in it. */
export const ANewChatFromARow = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas, userEvent }) => {
    const nav = await sidebar(canvas);
    nav.getByRole("link", { name: "Rewrite the README" }).focus();
    await userEvent.click(nav.getByRole("button", { name: "New in Rewrite the README" }));
    const menu = within(await within(document.body).findByRole("menu"));
    await expect(menu.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "New Page",
      "New Database",
      "New chat",
    ]);
    await userEvent.click(menu.getByRole("menuitem", { name: "New chat" }));
    await expect(await canvas.findByRole("heading", { name: "New chat" })).toBeVisible();
    // A new chat has no row yet: its Workspace is the nearest one.
    await expect(nav.getByRole("link", { name: "Rewrite the README" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  },
});

/** An older Chat has no row, so its Project is marked. */
export const APlaceWithoutARow = meta.story({
  ...appAt(`/projects/loom/chats/${chats[3]!.id}`),
  play: async ({ canvas }) => {
    const nav = await sidebar(canvas);
    await expect(nav.getByRole("link", { name: "loom-reimagined" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    await expect(
      within(canvas.getByRole("navigation", { name: "Breadcrumb" })).getByText(chats[3]!.title),
    ).toBeVisible();
  },
});

/** Folding what the person is in marks the row it folds into. */
export const FoldedOverThePlace = meta.story({
  ...appAt(`${at(ids.idle)}/code`),
  play: async ({ canvas, userEvent }) => {
    const nav = await sidebar(canvas);
    const current = () => nav.getAllByRole("link").filter((link) => link.ariaCurrent !== null);
    // Going there unfolded the way to it.
    await waitFor(() => expect(current().map((link) => link.title)).toEqual(["Code"]));
    await userEvent.click(nav.getByRole("button", { name: "Fold Rename the Chat page" }));
    await expect(current().map((link) => link.title)).toEqual(["Rename the Chat page"]);
    await userEvent.click(nav.getByRole("button", { name: "Fold loom-reimagined" }));
    await expect(current().map((link) => link.title)).toEqual(["loom-reimagined"]);
  },
});

/** One Tab stop: arrows move, fold and unfold, Enter opens, and Alt+↓ moves a row down. */
export const FromTheKeyboard = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas, userEvent }) => {
    const nav = await sidebar(canvas);
    const project = nav.getByRole("link", { name: "loom-reimagined" });
    const stops = () =>
      nav.getAllByRole("link").filter((row) => row.dataset.treeItem && row.tabIndex === 0);
    await waitFor(() => expect(stops()).toEqual([project]));
    project.focus();
    await userEvent.keyboard("{ArrowDown}");
    await expect(document.activeElement).toHaveAttribute("title", "Add a Linux build");
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await waitFor(() =>
      expect(names(under(nav, "loom-reimagined")).slice(0, 2)).toEqual([
        "Rewrite the README",
        "Add a Linux build",
      ]),
    );
    await expect(document.activeElement).toHaveAttribute("title", "Add a Linux build");
    // ← goes out to the Project, then folds it; → unfolds it, then goes in.
    await userEvent.keyboard("{ArrowLeft}");
    await expect(project).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    await expect(project).toHaveAttribute("aria-expanded", "false");
    await userEvent.keyboard("{ArrowRight}");
    await expect(project).toHaveAttribute("aria-expanded", "true");
    await userEvent.keyboard("{ArrowRight}");
    await expect(document.activeElement).toHaveAttribute("title", "Rewrite the README");
    await expect(stops()).toHaveLength(1);
    await userEvent.keyboard("{Enter}");
    await expect(
      await canvas.findByRole("heading", { name: "Rewrite the README", level: 1 }),
    ).toBeVisible();
    await expect(document.activeElement).toHaveAttribute("title", "Rewrite the README");
  },
});

const lowerEdgeOf = (row: Element) => {
  const { left, bottom } = row.getBoundingClientRect();
  return { clientX: left + 20, clientY: bottom - 2 };
};

/** Dragging a row onto another's lower half drops it just below; the order is kept. */
export const DraggingAWorkspace = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas }) => {
    const nav = await sidebar(canvas);
    const rows = () => under(nav, "loom-reimagined").getAllByRole("link");
    const dragged = rows()[0]!.parentElement!;
    const target = rows()[2]!.closest("li")!;
    const to = lowerEdgeOf(target);
    drag(dragged, target, to);
    pointer("pointerup", target, to);
    await waitFor(() =>
      expect(
        rows()
          .slice(0, 3)
          .map((link) => link.title),
      ).toEqual(["Rewrite the README", "Make the app fit a phone", "Add a Linux build"]),
    );
  },
});

const draggingOverARow = appAt("/projects/loom");
/** While a row is dragged, a line shows where it would drop. */
export const DraggingOverARow = meta.story({
  ...draggingOverARow,
  parameters: { ...draggingOverARow.parameters, ...whileHeld },
  play: async ({ canvas }) => {
    const nav = await sidebar(canvas);
    const rows = under(nav, "loom-reimagined").getAllByRole("link");
    const target = rows[2]!.closest("li")!;
    drag(rows[0]!.parentElement!, target, lowerEdgeOf(target));
    // Its first child is the line, over the row's lower edge.
    await waitFor(() =>
      expect(
        Math.abs(
          target.firstElementChild!.getBoundingClientRect().bottom -
            target.getBoundingClientRect().bottom,
        ),
      ).toBeLessThan(4),
    );
  },
});

/** A row's right-click menu is its "…": what it can't do now is listed, with why. */
export const AWorkspacesMenu = meta.story({
  ...appAt("/projects/loom"),
  parameters: { ...appAt("/projects/loom").parameters, ...underAMenu },
  play: async ({ canvas }) => {
    const nav = await sidebar(canvas);
    const row = nav.getByRole("link", { name: "Rewrite the README" });
    const { left, bottom } = row.getBoundingClientRect();
    fireEvent.contextMenu(row, { clientX: left + 24, clientY: bottom - 8 });
    const menu = within(
      await within(document.body).findByRole("menu", { name: "More for Rewrite the README" }),
    );
    await expect(menu.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "New Page",
      "New Database",
      "New chat",
      `Move up${formatChord("Alt+ArrowUp", detectPlatform())}`,
      `Move down${formatChord("Alt+ArrowDown", detectPlatform())}`,
      "Add to favorites",
      "Copy link",
      "Copy branch name",
      "Copy Worktree path",
      "Land…Landing waits until Claude is done.",
      "Close…",
    ]);
    await expect(menu.getByRole("menuitem", { name: /^Land…/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    // Only its own words fade: why stays readable.
    await expect(getComputedStyle(menu.getByRole("menuitem", { name: /^Land…/ })).opacity).toBe(
      "1",
    );
  },
});

/** A Project's "+" makes a Page, a chat or a Workspace in it; "…" holds that and the rest, removal last. */
export const AProjectsMenus = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas, userEvent }) => {
    const nav = await sidebar(canvas);
    const body = within(document.body);
    const items = async () =>
      within(await body.findByRole("menu"))
        .getAllByRole("menuitem")
        .map((item) => item.textContent);
    nav.getByRole("link", { name: "loom-reimagined" }).focus();
    await userEvent.click(nav.getByRole("button", { name: "New in loom-reimagined" }));
    await expect(await items()).toEqual(["New Page", "New Database", "New chat", "New Workspace"]);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("menu")).toBeNull());
    await userEvent.click(nav.getByRole("button", { name: "More for loom-reimagined" }));
    await expect(await items()).toEqual([
      "New Page",
      "New Database",
      "New chat",
      "New Workspace",
      `Move upIt's at the top.${formatChord("Alt+ArrowUp", detectPlatform())}`,
      `Move down${formatChord("Alt+ArrowDown", detectPlatform())}`,
      "Add to favorites",
      "Copy link",
      "New Template",
      "Project settings",
      "Import…",
      "Export…It has no Pages.",
      "Remove from Loom",
    ]);
  },
});

/** "New Database" leads on to an empty one, to Loom's own Templates and to a file, in "+", "…" and New alike. */
export const ANewDatabaseFromARow = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas, userEvent }) => {
    const nav = await sidebar(canvas);
    const body = within(document.body);
    const offered = async () =>
      within((await body.findByRole("menuitem", { name: "Reading list" })).closest("[role=menu]")!)
        .getAllByRole("menuitem")
        .map((item) => item.textContent);
    const all = ["Empty", "📋Tasks", "🌤️Daily notes", "📖Reading list", "From a CSV file…"];
    await userEvent.click(nav.getByRole("button", { name: "New" }));
    await userEvent.click(await body.findByRole("menuitem", { name: "Database" }));
    await expect(await offered()).toEqual(all);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("menu")).toBeNull());
    const row = nav.getByRole("link", { name: "loom-reimagined" });
    const { left, bottom } = row.getBoundingClientRect();
    fireEvent.contextMenu(row, { clientX: left + 24, clientY: bottom - 8 });
    // By the keyboard, as on a row that has the focus.
    (await body.findByRole("menuitem", { name: "New Database" })).focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(await offered()).toEqual(all);
    await userEvent.keyboard("{End}{ArrowUp}{Enter}");
    await expect(await canvas.findByRole("textbox", { name: "Page title" })).toHaveValue(
      "Reading list",
    );
    const tree = within(canvas.getByRole("list", { name: "In loom-reimagined" }));
    await expect(tree.getByRole("link", { name: "Reading list" })).toBeVisible();
  },
});

const databasesOffered = ["Empty", "Tasks", "Daily notes", "Reading list", "From a CSV file…"];
/** Opens what "Database" in New leads to, and leaves it open. */
async function openNewDatabase(newButton: HTMLElement, userEvent: UserEventObject) {
  const body = within(document.body);
  await userEvent.click(newButton);
  (await body.findByRole("menuitem", { name: "Database" })).focus();
  await userEvent.keyboard("{ArrowRight}");
  for (const name of databasesOffered) {
    const { left, right } = (await body.findByRole("menuitem", { name })).getBoundingClientRect();
    await expect(left).toBeGreaterThanOrEqual(0);
    await expect(right).toBeLessThanOrEqual(innerWidth);
  }
}

/** What "Database" in New offers: an empty one, or one from Loom's own Templates. */
export const DatabasesInNew = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas, userEvent }) => {
    const nav = await sidebar(canvas);
    await openNewDatabase(nav.getByRole("button", { name: "New" }), userEvent);
  },
});

/** The same on a phone. */
export const DatabasesInNewOnAPhone = meta.story({
  ...appAt("/projects/loom"),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /^Show the sidebar/ }));
    const drawer = within(await within(document.body).findByRole("dialog", { name: "Sidebar" }));
    await openNewDatabase(await drawer.findByRole("button", { name: "New" }), userEvent);
  },
});

/** "New Workspace" in a Project's "+" opens the dialog for that Project. */
export const ANewWorkspaceFromARow = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas, userEvent }) => {
    const nav = await sidebar(canvas);
    const body = within(document.body);
    nav.getByRole("link", { name: "loom-reimagined" }).focus();
    await userEvent.click(nav.getByRole("button", { name: "New in loom-reimagined" }));
    await userEvent.click(await body.findByRole("menuitem", { name: "New Workspace" }));
    await expect(await body.findByRole("dialog", { name: "New Workspace" })).toBeVisible();
  },
});

/** New, at the top: a Page, a chat or a Workspace in the Project the person is at, or a Project. */
export const TheNewMenu = meta.story({
  ...appAt("/projects/docs"),
  play: async ({ canvas, userEvent }) => {
    const nav = await sidebar(canvas);
    const body = within(document.body);
    await userEvent.click(nav.getByRole("button", { name: "New" }));
    await userEvent.click(await body.findByRole("menuitem", { name: "Chat" }));
    await expect(await canvas.findByRole("heading", { name: "New chat" })).toBeVisible();
    await expect(canvas.getByText("In loom-docs's own folder.")).toBeVisible();
    await userEvent.click(nav.getByRole("button", { name: "New" }));
    await userEvent.click(await body.findByRole("menuitem", { name: "Project" }));
    await expect(
      await body.findByRole("dialog", { name: "What is the Project called?" }),
    ).toBeVisible();
  },
});

const favourite = (canvas: Canvas) => canvas.getByRole("button", { name: "Favorite" });
const sent = fn();
const keep = (queryClient: QueryClient, favourites: string[]) =>
  queryClient.setQueryData<Settings>(settingsQuery.queryKey, (settings) => ({
    ...settings!,
    favourites,
  }));

/**
 * Favourites on top of the tree: a Project, a Workspace, a chat too old for a
 * row in the tree, and code, named by what it is the code of. One that is gone is left out.
 */
export const Favourites = meta.story({
  ...appAt(`/projects/loom/chats/${chats[4]!.id}`),
  beforeEach: seeded((queryClient) =>
    keep(queryClient, [
      step.chat(chats[4]!.id),
      step.workspace(ids.needsYou),
      step.project("sold"),
      step.code({ projectId: "loom", workspaceId: ids.idle }),
      step.code({ projectId: "docs" }),
      step.project("dotfiles"),
    ]),
  ),
  play: async ({ canvas, userEvent }) => {
    const nav = await sidebar(canvas);
    const list = within(nav.getByRole("list", { name: "Favorites" }));
    await expect(names(list)).toEqual([
      chats[4]!.title,
      "Rewrite the README",
      "Code in Rename the Chat page",
      "Code in loom-docs",
      "dotfiles",
    ]);
    // How each is doing shows here as in the tree.
    await expect(list.getByRole("img", { name: "Needs you" })).toBeVisible();
    // The place itself is marked, and in the tree the nearest row above it.
    await expect(list.getByRole("link", { name: chats[4]!.title })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(nav.getByRole("link", { name: "loom-reimagined" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    await expect(favourite(canvas)).toHaveAttribute("aria-pressed", "true");
    // They keep the order they were added in: the keys that move a row move the tree's alone.
    const inTheTree = () => names(under(nav, "loom-reimagined")).slice(0, 2);
    const [first, second] = inTheTree();
    list.getByRole("link", { name: "Rewrite the README" }).focus();
    await userEvent.keyboard("{Alt>}{ArrowUp}{ArrowDown}{/Alt}");
    await expect(inTheTree()).toEqual([first, second]);
    under(nav, "loom-reimagined").getByRole("link", { name: first! }).focus();
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await waitFor(() => expect(inTheTree()).toEqual([second, first]));
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    await waitFor(() => expect(inTheTree()).toEqual([first, second]));
    // The group has one Tab stop of its own.
    list.getByRole("link", { name: chats[4]!.title }).focus();
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await expect(
      await canvas.findByRole("heading", { name: "Rewrite the README", level: 1 }),
    ).toBeVisible();
  },
});

/** The star in the top bar adds what shows and takes it away; so does "…" on a row. */
export const AddingAFavourite = meta.story({
  ...appAt(at(ids.idle)),
  play: async ({ canvas, userEvent }) => {
    const nav = await sidebar(canvas);
    const group = () => nav.queryByRole("list", { name: "Favorites" });
    // Nothing is one yet, so there is no group.
    await expect(nav.queryByText("Favorites")).toBeNull();
    await expect(favourite(canvas)).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(favourite(canvas));
    await waitFor(() => expect(names(within(group()!))).toEqual(["Rename the Chat page"]));
    await expect(favourite(canvas)).toHaveAttribute("aria-pressed", "true");

    const pick = async (row: HTMLElement, item: string) => {
      fireEvent.contextMenu(row);
      await userEvent.click(await within(document.body).findByRole("menuitem", { name: item }));
    };
    const project = under(nav, "loom-reimagined");
    await pick(project.getByRole("link", { name: chats[0]!.title }), "Add to favorites");
    await waitFor(() =>
      // A new one goes below, so none moves under the pointer.
      expect(names(within(group()!))).toEqual(["Rename the Chat page", chats[0]!.title]),
    );
    await pick(
      within(group()!).getByRole("link", { name: "Rename the Chat page" }),
      "Remove from favorites",
    );
    await waitFor(() => expect(names(within(group()!))).toEqual([chats[0]!.title]));
    await expect(favourite(canvas)).toHaveAttribute("aria-pressed", "false");
    await pick(project.getByRole("link", { name: chats[0]!.title }), "Remove from favorites");
    await waitFor(() => expect(nav.queryByText("Favorites")).toBeNull());
  },
});

/** The server refuses one while another window adds its own: that one stays. */
export const AFavouriteRefused = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: seeded((queryClient) =>
    queryClient.setMutationDefaults(orpc.settings.setFavourite.mutationKey(), {
      mutationFn: async (input: FavouriteInput) => {
        sent(input);
        keep(queryClient, [step.project("docs")]);
        throw new Error("The database is locked");
      },
    }),
  ),
  play: async ({ canvas, userEvent }) => {
    const nav = await sidebar(canvas);
    sent.mockClear();
    await userEvent.click(favourite(canvas));
    const toast = await screen.findByText("Couldn't change the favorites");
    await waitFor(() => expect(toast).toBeVisible());
    await expect(screen.getByText("The database is locked.")).toBeVisible();
    await expect(sent.mock.calls).toEqual([[{ key: step.project("loom"), is: true }]]);
    await expect(names(within(nav.getByRole("list", { name: "Favorites" })))).toEqual([
      "loom-docs",
    ]);
    await expect(favourite(canvas)).toHaveAttribute("aria-pressed", "false");
  },
});

/** Loom without a Project: the sidebar says so, and the page offers to add one. */
export const NoProjects = meta.story({
  ...appAt("/"),
  beforeEach: seeded((queryClient: QueryClient) =>
    queryClient.setQueryData<Project[]>(projectsQuery.queryKey, []),
  ),
  play: async ({ canvas }) => {
    const nav = await sidebar(canvas);
    await expect(nav.getByText("No Projects yet.")).toBeVisible();
    await expect(
      await canvas.findByRole("heading", { name: "What is your first Project called?" }),
    ).toBeVisible();
  },
});

/** The drawer on a phone: taller rows, and each row's "…" always shows. */
export const InTheDrawer = meta.story({
  ...appAt("/projects/loom"),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /^Show the sidebar/ }));
    const drawer = within(await within(document.body).findByRole("dialog", { name: "Sidebar" }));
    await expect(await drawer.findByRole("link", { name: "Rewrite the README" })).toBeVisible();
    await expect(useSidebar.getState().hidden).toBe(false);
  },
});
