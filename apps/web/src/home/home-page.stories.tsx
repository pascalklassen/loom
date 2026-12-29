import type { Session } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import { inTheMorning } from "../../.storybook/clock.ts";
import { writtenIn } from "../../.storybook/message-box.ts";
import preview from "../../.storybook/preview.tsx";
import { chats, dotfiles, ids, seedSidebar } from "../../.storybook/sidebar-data.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { orpc } from "../rpc/client.ts";
import { useRecent } from "../shell/recent-things.ts";
import { step } from "../shell/trail.ts";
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
    await expect(canvas.queryByRole("button", { name: "Favourite" })).toBeNull();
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
    await expect(await canvas.findByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent(
      "dotfiles/Which shell is this for?",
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
