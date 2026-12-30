import type { Session } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import { inTheMorning } from "../../.storybook/clock.ts";
import { writtenIn } from "../../.storybook/message-box.ts";
import preview from "../../.storybook/preview.tsx";
import { chats, dotfiles, ids, seedSidebar } from "../../.storybook/sidebar-data.ts";
import { sampleId } from "../attachments/attachment-samples.ts";
import { allProjectsChats } from "../chats/chat-samples.ts";
import { useComposerStore } from "../chats/composer-store.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { earlier, seedDailyNotes, today } from "../daily-notes/daily-notes-samples.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { orpc } from "../rpc/client.ts";
import { useRecent } from "../shell/recent-things.ts";
import { step } from "../shell/trail.ts";
import { seedTasks, sevenDue, tellTasks } from "../tasks/task-samples.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";

// Home in the frame, where Loom opens.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  beforeEach: [
    inTheMorning,
    seeded(seedSidebar),
    () => {
      useRecent.setState({
        keys: [
          step.code({ projectId: "docs" }),
          step.workspace(ids.idle),
          // Gone since: the next one takes its place.
          step.workspace("1a000000-0000-4000-8000-00000000dead"),
          step.chat(chats[1]!.id),
          step.project("dotfiles"),
          step.workspace(ids.working),
        ],
      });
    },
  ],
});

type Canvas = ReturnType<typeof within>;
const page = async (canvas: Canvas) => {
  const main = within(await canvas.findByRole("main"));
  await expect(await main.findByRole("heading", { name: "Good morning", level: 1 })).toBeVisible();
  return main;
};
const sections = (main: Canvas) =>
  main.queryAllByRole("heading", { level: 2 }).map((each: HTMLElement) => each.textContent);
const names = (main: Canvas, list: string) =>
  within(main.getByRole("list", { name: list }))
    .getAllByRole("link")
    .map((link: HTMLElement) => link.textContent);
const change = (loaded: Record<string, unknown>, sessions: (all: Session[]) => Session[]) =>
  (loaded.queryClient as QueryClient).setQueryData<Session[]>(sessionsQuery.queryKey, (all) =>
    sessions(all!),
  );
const atPeace = (session: Session): Session =>
  session.state === "needs-you" ? { ...session, state: "idle" } : session;

/** What waits, what the person had open here as cards, and the latest chats of every Project. */
export const WithEverything = meta.story({
  ...appAt("/"),
  play: async ({ canvas }) => {
    const main = await page(canvas);
    await expect(sections(main)).toEqual(["Waiting for you", "Recent", "Latest chats"]);
    // The one that began to wait last comes first.
    await expect(names(main, "Waiting for you")).toEqual([chats[0]!.title, "A chat"]);
    await expect(main.getByText("loom-reimagined › Rewrite the README")).toBeVisible();
    await expect(names(main, "Recent")).toEqual([
      "Code",
      "Rename the Chat page",
      chats[1]!.title,
      "dotfiles",
    ]);
    await expect(names(main, "Latest chats")).toEqual(chats.slice(0, 3).map(({ title }) => title));
    const nav = within(canvas.getByRole("navigation", { name: "Sidebar" }));
    await expect(nav.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
    // Home is no thing to keep.
    await expect(canvas.queryByRole("button", { name: "Favorite" })).toBeNull();
  },
});

/** The day's note stands over what the person had open, once a Project keeps them. */
export const WithTodaysNote = meta.story({
  ...appAt("/"),
  beforeEach: seeded((queryClient) => seedDailyNotes(queryClient, [today, ...earlier])),
  play: async ({ canvas }) => {
    const main = await page(canvas);
    await expect(sections(main)).toEqual(["Waiting for you", "Today", "Recent", "Latest chats"]);
    await expect(main.getByText("Tuesday, 15 December 2026")).toBeVisible();
    const link = main.getByRole("link", { name: "Today's note" });
    await expect(link).toHaveAttribute("href", `/pages/${today.page.id}`);
  },
});

export const OpeningTodaysNote = meta.story({
  ...WithTodaysNote.input,
  play: async ({ canvas, userEvent }) => {
    const main = await page(canvas);
    await userEvent.click(main.getByRole("link", { name: "Today's note" }));
    await expect(await canvas.findByRole("textbox", { name: "Page title" })).toHaveValue(
      "Tuesday, 15 December 2026",
    );
  },
});

/** The same on a phone, before there is one: a press makes it. */
export const WithTodaysNoteOnAPhone = meta.story({
  ...appAt("/"),
  globals: { viewport: { value: "phone" } },
  beforeEach: seeded((queryClient) => seedDailyNotes(queryClient)),
  play: async ({ canvas }) => {
    const main = await page(canvas);
    const link = main.getByRole("link", { name: "Today's note" });
    await expect(link).toHaveAttribute("href", "/today");
  },
});

/** Nobody waits: the section isn't there. */
export const NothingWaiting = meta.story({
  ...appAt("/"),
  beforeEach: ({ loaded }) => {
    change(loaded, (all) => all.map(atPeace));
  },
  play: async ({ canvas }) => {
    await expect(sections(await page(canvas))).toEqual(["Recent", "Latest chats"]);
  },
});

const due = {
  ...appAt("/"),
  beforeEach: seeded((queryClient) => seedTasks(queryClient, sevenDue)),
};
const firstFive = [
  "Write the release notes",
  "Fix the water butt",
  "Clean out the greenhouse, and wash the panes inside and out",
  "🥔Order seed potatoes",
  "Answer the first bug report",
];

/** Seven Tasks are due or late: the first five of them, and the way to all. */
export const SevenDue = meta.story({
  ...due,
  play: async ({ canvas, userEvent }) => {
    const main = await page(canvas);
    await expect(sections(main)).toEqual(["Waiting for you", "Today", "Recent", "Latest chats"]);
    await expect(names(main, "Today")).toEqual(firstFive);
    await userEvent.click(main.getByRole("link", { name: "All tasks" }));
    await expect(await canvas.findByRole("heading", { name: "All tasks", level: 1 })).toBeVisible();
    await userEvent.click(canvas.getByRole("link", { name: "Home" }));
    await page(canvas);
  },
});

/** The day's note and what is due share the one section, the note first. */
export const NoteAndTasks = meta.story({
  ...due,
  beforeEach: [due.beforeEach, seeded((queryClient) => seedDailyNotes(queryClient, [today]))],
  play: async ({ canvas }) => {
    const main = await page(canvas);
    await expect(sections(main)).toEqual(["Waiting for you", "Today", "Recent", "Latest chats"]);
    await expect(names(main, "Today's note")).toEqual(["Today's note"]);
    await expect(names(main, "Today")).toEqual(firstFive);
  },
});

/** One that is done keeps its place until the person leaves, and the next one comes up after the others. */
export const DoneOnHome = meta.story({
  ...due,
  play: async ({ canvas, userEvent }) => {
    const main = await page(canvas);
    await userEvent.click(main.getByRole("button", { name: /^State of Fix the water butt: / }));
    const panel = within(await within(document.body).findByRole("dialog"));
    await userEvent.click(await panel.findByRole("option", { name: "Done" }));
    await waitFor(() =>
      expect(getComputedStyle(main.getByText("Fix the water butt")).textDecorationLine).toBe(
        "line-through",
      ),
    );
    await expect(names(main, "Today")).toEqual([...firstFive, "Mend the fence"]);
  },
});

/** Those that another window or Claude did don't stand in the way of what is still late. */
export const DoneElsewhere = meta.story({
  ...due,
  play: async ({ canvas, loaded }) => {
    const main = await page(canvas);
    await expect(names(main, "Today")).toEqual(firstFive);
    tellTasks(
      loaded.queryClient as QueryClient,
      sevenDue
        .filter(({ page: { title } }) => title !== "Mend the fence" && title !== "Turn the compost")
        .map((task) => ({ ...task, status: "Done" })),
    );
    await waitFor(() =>
      expect(names(main, "Today")).toEqual([...firstFive, "Mend the fence", "Turn the compost"]),
    );
  },
});

export const SevenDueOnAPhone = meta.story({
  ...due,
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas }) => {
    const main = await page(canvas);
    await expect(names(main, "Today")).toEqual(firstFive);
    main.getByRole("heading", { name: "Today" }).scrollIntoView();
  },
});

/** A Loom with its first Project and nothing in it: the message box alone. */
export const NothingYet = meta.story({
  ...appAt("/"),
  beforeEach: [
    seeded((queryClient) => {
      queryClient.setQueryData(projectsQuery.queryKey, [dotfiles]);
      queryClient.setQueryData(workspacesQuery.queryKey, []);
      queryClient.setQueryData(sessionsQuery.queryKey, []);
    }),
    () => {
      useRecent.setState({ keys: [] });
    },
  ],
  play: async ({ canvas }) => {
    const main = await page(canvas);
    await expect(sections(main)).toEqual([]);
    await expect(main.getByRole("form", { name: "Start a Chat" })).toBeVisible();
  },
});

/** Three chats at first; the rest are a press away. A new one is on top. */
export const EveryChat = meta.story({
  ...appAt("/"),
  play: async ({ canvas, loaded, userEvent }) => {
    const main = await page(canvas);
    await userEvent.click(main.getByRole("button", { name: `Show ${chats.length - 3} more` }));
    await expect(names(main, "Latest chats")).toEqual(chats.map(({ title }) => title));
    // The button is gone, and the first one it showed has the focus.
    await expect(main.getByRole("link", { name: new RegExp(chats[3]!.title) })).toHaveFocus();
    const fresh = {
      ...chats[1]!,
      id: "5e000000-0000-4000-8000-0000000000ff",
      projectId: "docs",
      title: "Ask about the docs",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    change(loaded, (all) => [...all, fresh]);
    await waitFor(() => expect(names(main, "Latest chats")[0]).toBe("Ask about the docs"));
  },
});

const { west } = allProjectsChats;

/** Chats across all Projects are among the others, by when they moved last. */
export const ChatsOfBothKinds = meta.story({
  ...appAt("/"),
  beforeEach: ({ loaded }) => {
    change(loaded, (all) => [...all, { ...west.session, updatedAt: Date.now() - 20 * 60_000 }]);
    useRecent.setState({ keys: [step.chat(west.session.id), step.project("docs")] });
  },
  play: async ({ canvas }) => {
    const main = await page(canvas);
    await expect(names(main, "Latest chats")).toEqual([
      chats[0]!.title,
      west.session.title,
      chats[1]!.title,
    ]);
    const latest = within(main.getByRole("list", { name: "Latest chats" }));
    await expect(latest.getAllByRole("listitem")[1]).toHaveTextContent("All Projects");
    await expect(names(main, "Recent")).toEqual([west.session.title, "loom-docs"]);
    // The message box starts on the Project the person was in last, not on all of them.
    await expect(main.getByRole("button", { name: "Project: loom-docs" })).toBeVisible();
  },
});

/**
 * Radix hides the page behind an open menu from screen readers and keeps the focus in
 * the menu, so what is left in that page can't be reached.
 */
const underAMenu = {
  a11y: { config: { rules: [{ id: "aria-hidden-focus", enabled: false }] } },
};

/** What a message can be about: one Project, or all of them together. */
export const ThePicker = meta.story({
  ...appAt("/"),
  parameters: { ...appAt("/").parameters, ...underAMenu },
  play: async ({ canvas, userEvent }) => {
    const main = await page(canvas);
    await userEvent.click(main.getByRole("button", { name: /^Project: / }));
    const menu = within(await within(document.body).findByRole("menu"));
    const about = ["loom-reimagined", "loom-docs", "dotfiles", "All Projects"];
    await expect(menu.getAllByRole("menuitem")).toHaveLength(about.length);
    for (const [at, name] of about.entries()) {
      await expect(menu.getAllByRole("menuitem")[at]).toHaveAccessibleName(name);
    }
  },
});

const createdAcross = fn(async (_input: unknown) => west.session);

/** With all of them picked, the chat gets their Pages and nothing that could be allowed. */
export const AskingAcrossAllProjects = meta.story({
  ...appAt("/"),
  beforeEach: ({ loaded }) => {
    createdAcross.mockClear();
    // A choice made for a Project before doesn't go along.
    useComposerStore.setState({ ways: { home: { permissionMode: "full-access" } } });
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.session.create.mutationKey(), {
      mutationFn: createdAcross,
    });
    return () => useComposerStore.setState({ words: {}, ways: {}, projects: {} });
  },
  play: async ({ canvas, userEvent }) => {
    const main = await page(canvas);
    await userEvent.type(main.getByRole("textbox", { name: "Message" }), "Where is the safe?");
    await userEvent.click(main.getByRole("button", { name: /^Project: / }));
    await userEvent.click(
      await within(document.body).findByRole("menuitem", { name: "All Projects" }),
    );
    await expect(main.getByRole("button", { name: "Project: All Projects" })).toBeVisible();
    await expect(main.queryByRole("button", { name: /^Permissions/ })).toBeNull();
    await expect(main.getByRole("button", { name: /^Model/ })).toBeVisible();
    await expect(main.getByRole("button", { name: /^Reasoning/ })).toBeVisible();
    await userEvent.click(main.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(createdAcross).toHaveBeenCalledOnce());
    await expect(createdAcross.mock.calls[0]![0]).toEqual({
      attachments: [],
      images: [],
      projectId: null,
      text: "Where is the safe?",
      permissionMode: "ask",
    });
    await waitFor(() =>
      expect(canvas.getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent(
        /^All Projects\//,
      ),
    );
  },
});

/** Across all Projects a repository's file is left out, which is said; the person's own goes along. */
export const LeavingARepositorysFileOut = meta.story({
  ...appAt("/"),
  beforeEach: () => {
    const own = { kind: "attachment", id: sampleId(8), name: "tides.pdf", size: 348_000 } as const;
    useComposerStore.setState({
      chips: { home: [{ kind: "file", path: "src/boat.ts" }, own] },
      projects: { home: "loom" },
    });
    return () => useComposerStore.setState({ chips: {}, projects: {} });
  },
  play: async ({ canvas, userEvent }) => {
    const main = await page(canvas);
    const chips = () =>
      within(main.getByRole("list", { name: "Context" }))
        .getAllByRole("listitem")
        .map(({ textContent }) => textContent);
    await expect(chips()).toEqual(["boat.ts", "tides.pdf"]);
    await userEvent.click(main.getByRole("button", { name: /^Project: / }));
    await userEvent.click(
      await within(document.body).findByRole("menuitem", { name: "All Projects" }),
    );
    await waitFor(() => expect(chips()).toEqual(["tides.pdf"]));
    const why = await within(document.body).findByText(
      "boat.ts is left out: a chat across all Projects opens no files",
    );
    await waitFor(() => expect(why).toBeVisible());
  },
});

/** The picker on a phone. */
export const ThePickerOnAPhone = meta.story({
  ...appAt("/"),
  parameters: { ...appAt("/").parameters, ...underAMenu },
  globals: { viewport: { value: "phone" } },
  beforeEach: () => {
    useComposerStore.setState({ projects: { home: null } });
    return () => useComposerStore.setState({ projects: {} });
  },
  play: async ({ canvas, userEvent }) => {
    const main = await page(canvas);
    await userEvent.click(main.getByRole("button", { name: "Project: All Projects" }));
    await expect(await within(document.body).findByRole("menu")).toBeVisible();
  },
});

const created = fn(async (_input: unknown) => ({
  ...chats[1]!,
  id: "5e000000-0000-4000-8000-0000000000fe",
  projectId: "dotfiles",
  title: "Which shell is this for?",
}));

/** The message goes to the picked Project; at first that is the one the person was in last. */
export const AskingInAProject = meta.story({
  ...appAt("/"),
  beforeEach: ({ loaded }) => {
    created.mockClear();
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.session.create.mutationKey(), {
      mutationFn: created,
    });
  },
  play: async ({ canvas, userEvent }) => {
    const main = await page(canvas);
    await userEvent.type(
      main.getByRole("textbox", { name: "Message" }),
      "Which shell is this for?",
    );
    await userEvent.click(main.getByRole("button", { name: "Project: loom-docs" }));
    await userEvent.click(await within(document.body).findByRole("menuitem", { name: "dotfiles" }));
    // The words stay when the Project changes.
    await expect(main.getByRole("textbox", { name: "Message" })).toHaveTextContent(
      "Which shell is this for?",
    );
    await expect(main.getByRole("button", { name: "Project: dotfiles" })).toBeVisible();
    await userEvent.click(main.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(created).toHaveBeenCalledOnce());
    await expect(created.mock.calls[0]![0]).toMatchObject({
      projectId: "dotfiles",
      text: "Which shell is this for?",
    });
    // The chat opens, in that Project.
    await waitFor(() =>
      expect(canvas.getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent(
        "dotfiles/Which shell is this for?",
      ),
    );
  },
});

/** On a phone: two cards in a row, and each chat's place under its name. */
export const OnAPhone = meta.story({
  ...appAt("/"),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas, canvasElement }) => {
    await page(canvas);
    const root = canvasElement.ownerDocument.documentElement;
    await expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
  },
});

/** Starting a chat hangs until the story lets the server answer with one of the Project's chats. */
function hangingStart(loaded: Record<string, unknown>) {
  const answer = Promise.withResolvers<Session>();
  (loaded.queryClient as QueryClient).setMutationDefaults(orpc.session.create.mutationKey(), {
    mutationFn: () => answer.promise,
  });
  return () => answer.resolve({ ...chats[1]!, createdAt: Date.now() });
}

/** What the person types while a chat starts is the next message: it goes along to that chat. */
export const TypedWhileAChatStarts = meta.story({
  ...appAt("/"),
  play: async ({ canvas, loaded, userEvent }) => {
    const main = await page(canvas);
    const answer = hangingStart(loaded);
    await userEvent.type(main.getByRole("textbox", { name: "Message" }), "Look at this{Enter}");
    await userEvent.keyboard("And that{ArrowLeft>4/}");
    answer();
    await main.findByRole("heading", { name: chats[1]!.title, level: 1 });
    // The caret goes along, so the person types on.
    await waitFor(() => expect(main.getByRole("textbox", { name: "Message" })).toHaveFocus());
    await userEvent.keyboard("at ");
    await expect(writtenIn(main.getByRole("textbox", { name: "Message" }))).toBe("And at that");
    // Nothing of it is left on Home.
    await userEvent.click(
      within(canvas.getByRole("navigation", { name: "Sidebar" })).getByRole("link", {
        name: "Home",
      }),
    );
    await expect(writtenIn((await page(canvas)).getByRole("textbox", { name: "Message" }))).toBe(
      "",
    );
    // Back, for the picture.
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await main.findByRole("heading", { name: chats[1]!.title, level: 1 });
    await expect(writtenIn(await main.findByRole("textbox", { name: "Message" }))).toBe(
      "And at that",
    );
  },
});

/** Gone elsewhere while a chat starts, the person stays there; the chat has its row in the tree. */
export const LeavingWhileAChatStarts = meta.story({
  ...appAt("/"),
  play: async ({ canvas, loaded, userEvent }) => {
    const answer = hangingStart(loaded);
    change(loaded, (all) => all.filter(({ id }) => id !== chats[1]!.id));
    const nav = within(canvas.getByRole("navigation", { name: "Sidebar" }));
    const message = () => canvas.getByRole("textbox", { name: "Message" });
    await page(canvas);
    await userEvent.type(message(), "Look at this{Enter}");
    await userEvent.type(message(), "Something else");
    await userEvent.click(nav.getByRole("link", { name: /^Inbox/ }));
    await canvas.findByRole("heading", { name: "Inbox", level: 1 });
    answer();
    await expect(await nav.findByRole("link", { name: chats[1]!.title })).toBeInTheDocument();
    await expect(canvas.getByRole("heading", { name: "Inbox", level: 1 })).toBeVisible();
    // What was typed on Home after it is still there.
    await userEvent.click(nav.getByRole("link", { name: "Home" }));
    await page(canvas);
    await expect(writtenIn(message())).toBe("Something else");
  },
});

/** In German, with the sidebar beside it. */
export const InGerman = meta.story({
  ...appAt("/"),
  globals: { language: "de-DE" },
  play: async ({ canvas }) => {
    const main = within(await canvas.findByRole("main"));
    await expect(
      await main.findByRole("heading", { name: "Guten Morgen", level: 1 }),
    ).toBeVisible();
    await expect(sections(main)).toEqual(["Wartet auf dich", "Zuletzt geöffnet", "Neueste Chats"]);
    const sidebar = within(canvas.getByRole("navigation", { name: "Seitenleiste" }));
    await expect(sidebar.getByRole("link", { name: "Posteingang (2 warten)" })).toBeVisible();
    await expect(sidebar.getByRole("list", { name: "Projekte" })).toBeVisible();
  },
});
