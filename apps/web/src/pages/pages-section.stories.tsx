import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { garden, ids, seedSidebar } from "../../.storybook/sidebar-data.ts";
import { orpc } from "../rpc/client.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { pageIds, samplePage } from "./page-samples.ts";
import { pagesQuery } from "./pages-query.ts";

// Where Pages are found and made: in the tree, on their Project's page, and from
// "New", "+" and Search.

const day = 24 * 60;

function withPages(queryClient: QueryClient) {
  const undo = seedSidebar(queryClient);
  queryClient.setQueryData(pagesQuery.queryKey, [
    samplePage(pageIds.plan, "The first version of Pages", 3 * day, { updatedAt: Date.now() }),
    samplePage(pageIds.workspace, "What the README has to say", 2 * day, {
      workspaceId: ids.needsYou,
    }),
    // Its Workspace is closed, so it has no row.
    samplePage(pageIds.long, "Colors that were tried", day, { workspaceId: ids.closed }),
    samplePage(pageIds.untitled, "", 5),
  ]);
  return undo;
}

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  beforeEach: seeded(withPages),
});

type Canvas = ReturnType<typeof within>;
const names = (list: HTMLElement) =>
  within(list)
    .getAllByRole("link")
    .map((link) => link.textContent);
const body = () => within(document.body);
/** Resolves once a new Page shows, the caret in its title. */
async function newPageShows(canvas: Canvas) {
  // The Page before it stays until this one can be drawn.
  await waitFor(() => {
    const title = canvas.getByRole("textbox", { name: "Page title" });
    void expect(title).toHaveValue("");
    void expect(title).toHaveFocus();
  });
}
const wayOf = (canvas: Canvas) => canvas.getByRole("navigation", { name: "Breadcrumb" });

/** On the Project's page, its Workspaces' too; in the tree, each where it is, the newest on top. */
export const OnAProjectsPage = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas, userEvent }) => {
    const main = within(await canvas.findByRole("main"));
    await expect(names(await main.findByRole("list", { name: "Pages" }))).toEqual([
      "The first version of Pages",
      "Untitled",
      "Colors that were tried",
      "What the README has to say",
    ]);
    await expect(main.getByText("Try a new palette", { selector: "span" })).toBeVisible();
    const tree = within(canvas.getByRole("list", { name: "In loom-reimagined" }));
    const rows = tree.getAllByRole("link").map((link) => link.textContent);
    await expect(rows.slice(6, 8)).toEqual(["Untitled", "The first version of Pages"]);
    await expect(rows).not.toContain("Colors that were tried");
    await userEvent.click(tree.getByRole("button", { name: "Unfold Rewrite the README" }));
    await expect(names(canvas.getByRole("list", { name: "In Rewrite the README" }))).toEqual([
      "What the README has to say",
      "A chat",
      "Code",
    ]);
  },
});

/** "New Page" there opens a new one in the Project. */
export const MadeOnAProjectsPage = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas, userEvent }) => {
    const main = within(await canvas.findByRole("main"));
    await userEvent.click(await main.findByRole("button", { name: "New Page" }));
    await newPageShows(canvas);
    await expect(wayOf(canvas)).toHaveTextContent("loom-reimagined/Untitled");
  },
});

/** From "+" on a Workspace's row, in the Workspace. */
export const MadeInAWorkspace = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas, userEvent }) => {
    const nav = within(await canvas.findByRole("list", { name: "Projects" }));
    nav.getByRole("link", { name: "Rewrite the README" }).focus();
    await userEvent.click(nav.getByRole("button", { name: "New in Rewrite the README" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "New Page" }));
    await newPageShows(canvas);
    await expect(wayOf(canvas)).toHaveTextContent("Rewrite the README/Untitled");
  },
});

/** From New, where the person is: beside the Page that shows, in its Workspace. */
export const MadeFromNew = meta.story({
  ...appAt(`/pages/${pageIds.workspace}`),
  play: async ({ canvas, userEvent }) => {
    await canvas.findByRole("textbox", { name: "Text" });
    await userEvent.click(canvas.getByRole("button", { name: "New" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Page" }));
    await newPageShows(canvas);
    await expect(wayOf(canvas)).toHaveTextContent("Rewrite the README/Untitled");
  },
});

/** A Project without a repository has Pages and chats, and "+" offers both. */
export const WithoutARepository = meta.story({
  ...appAt("/projects/garden"),
  beforeEach: seeded((queryClient) => {
    queryClient.setQueryData(projectsQuery.queryKey, [garden]);
  }),
  play: async ({ canvas, userEvent }) => {
    const nav = within(await canvas.findByRole("list", { name: "Projects" }));
    nav.getByRole("link", { name: "Garden" }).focus();
    await userEvent.click(nav.getByRole("button", { name: "New in Garden" }));
    const items = await body().findAllByRole("menuitem");
    await expect(items.map((item) => item.textContent)).toEqual([
      "New Page",
      "New Database",
      "New chat",
    ]);
    await userEvent.click(items[0]!);
    await newPageShows(canvas);
    await expect(nav.getByRole("list", { name: "In Garden" })).toHaveTextContent("Untitled");
  },
});

/** Search finds a Page by its title, and one without a title as "Untitled". */
export const FoundInSearch = meta.story({
  ...appAt("/projects/docs"),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /^Search/ }));
    const dialog = within(await body().findByRole("dialog"));
    await userEvent.type(dialog.getByRole("combobox"), "Untitled");
    await expect(await dialog.findByRole("option", { name: /^Untitled/ })).toBeVisible();
    await userEvent.clear(dialog.getByRole("combobox"));
    await userEvent.type(dialog.getByRole("combobox"), "first version{Enter}");
    await canvas.findByRole("textbox", { name: "Text" });
    await expect(wayOf(canvas)).toHaveTextContent("loom-reimagined/The first version of Pages");
    await expect(canvas.getByRole("textbox", { name: "Page title" })).toHaveValue(
      "The first version of Pages",
    );
  },
});

/** It couldn't be made: the person stays where they were, and is told. */
export const CouldntBeMade = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: seeded((queryClient) =>
    queryClient.setMutationDefaults(orpc.page.create.mutationKey(), {
      mutationFn: () => Promise.reject(new Error("The disk is full.")),
    }),
  ),
  play: async ({ canvas, userEvent }) => {
    const main = within(await canvas.findByRole("main"));
    await userEvent.click(await main.findByRole("button", { name: "New Page" }));
    const told = await body().findByText("Couldn't make the Page");
    await waitFor(() => expect(told).toBeVisible());
    await expect(body().getByText("The disk is full.")).toBeVisible();
    await expect(main.getByRole("heading", { level: 1, name: "loom-reimagined" })).toBeVisible();
  },
});

/** From the sidebar's New on a phone: the drawer goes, and the caret is in the title. */
export const MadeOnAPhone = meta.story({
  ...appAt("/projects/loom"),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /^Show the sidebar/ }));
    const drawer = await body().findByRole("dialog", { name: "Sidebar" });
    await userEvent.click(within(drawer).getByRole("button", { name: "New" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Page" }));
    await waitFor(() => expect(drawer).not.toBeInTheDocument());
    await newPageShows(canvas);
  },
});

/** On a phone. */
export const OnAPhone = meta.story({
  ...appAt("/projects/loom"),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas }) => {
    const list = await canvas.findByRole("list", { name: "Pages" });
    list.scrollIntoView();
    await expect(within(list).getByRole("link", { name: "Untitled" })).toBeVisible();
  },
});
