import type { Page, Session, TrashEntry } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, screen, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { chats, seedSidebar } from "../../.storybook/sidebar-data.ts";
import { databasePage, tenRows } from "../databases/database-samples.ts";
import { samplePage } from "../pages/page-samples.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { trashQuery } from "../trash/trash-query.ts";
import {
  allProjectsChats,
  chatsChangingRows,
  landing,
  oldMap,
  parking,
  quayWall,
  visiting,
} from "./chat-samples.ts";
import { sessionsQuery } from "./sessions-query.ts";

// A chat across all Projects, in the whole app.

const { west, leadsOut } = allProjectsChats;
const ofAProject = chats.find(({ workspaceId }) => !workspaceId)!;
const inDocs = { projectId: "docs" };
const map = samplePage(oldMap.id, oldMap.title, 90, inDocs);

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  beforeEach: seeded((queryClient: QueryClient) => {
    const undo = seedSidebar(queryClient);
    queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, (sessions = []) => [
      ...sessions,
      west.session,
      leadsOut.session,
    ]);
    queryClient.setQueryData<Page[]>(pagesQuery.queryKey, [
      samplePage(landing.id, landing.title, 5, { icon: "⚓" }),
      samplePage(quayWall.id, quayWall.title, 5),
      samplePage(visiting.id, visiting.title, 5, inDocs),
      samplePage(parking.id, parking.title, 5, { ...inDocs, parentId: visiting.id }),
    ]);
    queryClient.setQueryData<TrashEntry[]>(trashQuery.queryKey, [
      {
        kind: "page",
        id: map.id,
        at: 0,
        by: { kind: "session", sessionId: west.session.id },
        pages: [map],
      },
    ]);
    return undo;
  }),
});

/** It says "All Projects" where others name theirs, and the sidebar marks Home, where such chats are. */
export const Open = meta.story({
  ...appAt(`/chats/${west.session.id}`),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("heading", { name: west.session.title, level: 1 }),
    ).toBeVisible();
    const way = within(canvas.getByRole("navigation", { name: "Breadcrumb" }));
    await expect(way.getByRole("link", { name: "All Projects" })).toHaveAttribute("href", "/");
    const sidebar = within(canvas.getByRole("navigation", { name: "Sidebar" }));
    await expect(sidebar.getByRole("link", { name: "Home" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    const bar = within(canvas.getAllByRole("banner")[0]!);
    await expect(bar.queryByRole("link", { name: /Code/ })).toBeNull();
    // Nothing to switch it to a Project with.
    const box = within(canvas.getByRole("form", { name: "Send a message" }));
    await expect(box.getAllByRole("button").map((each) => each.getAttribute("aria-label"))).toEqual(
      ["Attach files", "Send"],
    );
  },
});

/** The summary of a turn names the Project of each Page, a deleted one's too. */
export const PagesOfTwoProjects = meta.story({
  ...appAt(`/chats/${west.session.id}`),
  play: async ({ canvas, userEvent }) => {
    const summary = within(await canvas.findByRole("group", { name: "Changed in this turn" }));
    await waitFor(() =>
      expect(
        within(summary.getByRole("list", { name: "Changed Pages" }))
          .getAllByRole("button")
          .map((row) => row.textContent),
      ).toEqual([
        "⚓Landingloom-reimagined",
        "Visiting the quayloom-docs",
        "Where to parkloom-docs› Visiting the quayNew",
        "The old maploom-docsDeleted",
      ]),
    );
    await userEvent.click(summary.getByRole("button", { name: /^Visiting the quay/ }));
    await expect(
      await summary.findByRole("region", { name: "What changed in Visiting the quay" }),
    ).toHaveTextContent("Walk to the eastwest side");
    await expect(summary.getByRole("button", { name: "Undo in Visiting the quay" })).toBeVisible();
  },
});

const { everywhere: ofRows, everywhereOne: ofOneRow } = chatsChangingRows;
const withRows = seeded((queryClient: QueryClient) => {
  queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, (sessions = []) => [
    ...sessions,
    ofRows.session,
    ofOneRow.session,
  ]);
  queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (all = []) => [
    ...all,
    databasePage,
    ...tenRows.map(({ page }) => page),
  ]);
});
const changedIn = async (canvas: ReturnType<typeof within>) => {
  const summary = within(await canvas.findByRole("group", { name: "Changed in this turn" }));
  return within(summary.getByRole("list", { name: "Changed Pages" }));
};

/** Several rows are one line, which names their Database's Project; under it none says it again. */
export const RowsOfADatabase = meta.story({
  ...appAt(`/chats/${ofRows.session.id}`),
  beforeEach: withRows,
  play: async ({ canvas, userEvent }) => {
    const shown = await changedIn(canvas);
    const together = shown.getByRole("button");
    await waitFor(() =>
      expect(together).toHaveTextContent(/^Jobs in the gardenloom-reimagined2 rows$/),
    );
    await userEvent.click(together);
    const rows = within(shown.getByRole("list", { name: "Rows of Jobs in the garden" }));
    await expect(rows.getAllByRole("button").map((row) => row.textContent)).toEqual([
      `${tenRows[2]!.page.title}New`,
      "Mend the fence",
    ]);
  },
});

/** One row names its Project and its Database, also when it was only changed. */
export const OneRowOfADatabase = meta.story({
  ...appAt(`/chats/${ofOneRow.session.id}`),
  beforeEach: withRows,
  play: async ({ canvas }) => {
    const shown = await changedIn(canvas);
    await waitFor(() =>
      expect(shown.getByRole("button")).toHaveTextContent(
        /^Mend the fenceloom-reimagined› Jobs in the garden$/,
      ),
    );
  },
});

/**
 * Such a chat has read everything, and an address can carry words out: a picture
 * from elsewhere is never loaded, and a link to elsewhere has no address to open or
 * fetch ahead.
 */
export const NothingInAnAnswerLeadsOut = meta.story({
  ...appAt(`/chats/${leadsOut.session.id}`),
  play: async ({ canvas, canvasElement, userEvent }) => {
    const transcript = within(await canvas.findByRole("log", { name: "Transcript" }));
    await transcript.findByText("the tide tables");
    await userEvent.click(transcript.getByRole("button", { name: /Landing/ }));
    await transcript.findByRole("region", { name: "What changed in Landing" });
    // Its words lead to it, and ask first as a link does.
    const chart = await transcript.findByRole("link", { name: "[A chart of the tides]" });
    await expect(chart).toHaveAttribute("title", expect.stringContaining("example.com/chart.png"));
    // One that is a link looks like one.
    const picture = transcript.getByText("[A map]");
    await expect(getComputedStyle(picture).color).toBe(
      getComputedStyle(picture.closest("a")!).color,
    );
    const elsewhere = [...canvasElement.querySelectorAll("[href], [src], [srcset], [ping]")].filter(
      (each) =>
        ["href", "src", "srcset", "ping"].some((name) => {
          const address = each.getAttribute(name);
          return address && new URL(address, location.href).origin !== location.origin;
        }),
    );
    await expect(elsewhere).toEqual([]);
    await expect(
      performance.getEntriesByType("resource").map(({ name }) => name),
    ).not.toContainEqual(expect.stringContaining("example.com"));
    // A link to a Page is one.
    await expect(transcript.getAllByRole("link", { name: /Landing/ })[0]).toHaveAttribute(
      "href",
      `/pages/${landing.id}`,
    );
  },
});

/** It asks before it opens an address, and shows all of it; by the keyboard too. */
export const AskingBeforeAnAddress = meta.story({
  ...appAt(`/chats/${leadsOut.session.id}`),
  play: async ({ canvas, userEvent }) => {
    const transcript = within(await canvas.findByRole("log", { name: "Transcript" }));
    const link = await transcript.findByRole("link", { name: "another place" });
    await userEvent.click(link);
    const first = within(await screen.findByRole("dialog", { name: "Open this address?" }));
    await expect(first.getByRole("region", { name: "Address" })).toHaveTextContent(
      /^https?:\/\/example\.com\/no-scheme\?said=the\+safe\+is\+behind\+the\+clock$/,
    );
    await userEvent.click(first.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await expect(link).toHaveFocus();
    transcript.getByRole("link", { name: "the tide tables" }).focus();
    await userEvent.keyboard("{Enter}");
    const dialog = within(await screen.findByRole("dialog", { name: "Open this address?" }));
    await expect(dialog.getByRole("link", { name: "Open" })).toHaveAttribute(
      "href",
      "https://example.com/tides?said=the+safe+is+behind+the+clock",
    );
  },
});

/** A link in a passage of a Page, folded open in the chat, asks as well. */
export const AskingInAPassage = meta.story({
  ...appAt(`/chats/${leadsOut.session.id}`),
  play: async ({ canvas, userEvent }) => {
    const summary = within(await canvas.findByRole("group", { name: "Changed in this turn" }));
    await userEvent.click(summary.getByRole("button", { name: /Landing/ }));
    await userEvent.click(await summary.findByRole("link", { name: "the tide tables" }));
    await expect(await screen.findByRole("dialog", { name: "Open this address?" })).toBeVisible();
  },
});

/** A link to a Page beside it leads there at once: it stays in Loom. */
export const APageInAPassage = meta.story({
  ...appAt(`/chats/${leadsOut.session.id}`),
  play: async ({ canvas, userEvent }) => {
    const summary = within(await canvas.findByRole("group", { name: "Changed in this turn" }));
    await userEvent.click(summary.getByRole("button", { name: /Landing/ }));
    const link = await summary.findByRole("link", { name: quayWall.title });
    await expect(link).toHaveAttribute("href", `/pages/${quayWall.id}`);
    await userEvent.click(link);
    await expect(await canvas.findByRole("textbox", { name: "Page title" })).toHaveValue(
      quayWall.title,
    );
    await expect(screen.queryByRole("dialog")).toBeNull();
  },
});

/** "@" lists the Pages of every Project, each with its Project's name, and no file. */
export const MentioningAPage = meta.story({
  ...appAt(`/chats/${west.session.id}`),
  play: async ({ canvas, userEvent }) => {
    const words = await canvas.findByRole("textbox", { name: "Message" });
    await userEvent.type(words, "Compare @");
    const list = await canvas.findByRole("listbox", { name: "Mention a Page" });
    const offered = within(list)
      .getAllByRole("option")
      .map(({ textContent }) => textContent);
    await expect(offered.toSorted()).toEqual(
      [
        `⚓${landing.title}loom-reimagined`,
        `${quayWall.title}loom-reimagined`,
        `${visiting.title}loom-docs`,
        `${parking.title}loom-docs`,
      ].toSorted(),
    );
    await userEvent.keyboard("{Enter}");
    // It sees the Page anyway, so nothing says that this one opens to it.
    await expect(canvas.queryByText(/^Claude can read and change this Page/)).toBeNull();
  },
});

/** The address names a chat that is in a Project: it says so, and leads there. */
export const AChatOfAProject = meta.story({
  ...appAt(`/chats/${ofAProject.id}`),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("That chat is in a Project, not across all of them."),
    ).toBeVisible();
    await expect(canvas.getByRole("link", { name: "Open it there" })).toHaveAttribute(
      "href",
      `/projects/${ofAProject.projectId}/chats/${ofAProject.id}`,
    );
  },
});

/** The address names a chat that isn't there. */
export const NoSuchChat = meta.story({
  ...appAt("/chats/00000000-0000-4000-8000-000000000000"),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("That chat isn't in Loom. It may have been removed."),
    ).toBeVisible();
  },
});

/** On a phone. */
export const OnAPhone = meta.story({
  ...appAt(`/chats/${west.session.id}`),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole("log", { name: "Transcript" })).toBeVisible();
    // Every row names its Project whole, however little room its place has.
    const summary = within(canvas.getByRole("group", { name: "Changed in this turn" }));
    const projects = summary.getAllByText(/^loom-(docs|reimagined)$/);
    await expect(projects).toHaveLength(4);
    for (const { scrollWidth, clientWidth } of projects) {
      await expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    }
    const root = canvasElement.ownerDocument.documentElement;
    await expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
  },
});

/** The question before an address, on a phone. */
export const AskingOnAPhone = meta.story({
  ...appAt(`/chats/${leadsOut.session.id}`),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("link", { name: "the tide tables" }));
    await expect(await screen.findByRole("dialog", { name: "Open this address?" })).toBeVisible();
  },
});
