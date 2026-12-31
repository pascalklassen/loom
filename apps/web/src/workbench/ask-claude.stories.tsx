import type { Session } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, screen, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import { pressEsc } from "../../.storybook/press-esc.ts";
import { openSteps } from "../../.storybook/open-steps.ts";
import preview from "../../.storybook/preview.tsx";
import { sampleSessions } from "../chats/chat-samples.ts";
import { useComposerStore } from "../chats/composer-store.ts";
import { rememberChat } from "../chats/last-chat.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { monacoReady, peekMonaco } from "../code/monaco.ts";
import { seedCheckoutFiles } from "../files/file-samples.ts";
import { fileKey } from "../files/files-query.ts";
import { mixedStatus, seedGit } from "../git/git-samples.ts";
import { client, orpc } from "../rpc/client.ts";
import { useSidebar } from "../shell/sidebar-store.ts";
import {
  olderChat,
  sampleWorkspace,
  seedSampleWorkspace,
  workingChat,
} from "../workspaces/workspace-samples.ts";
import { layoutQueryKey } from "./layout-query.ts";
import { useRightSidebar } from "./right-sidebar-store.ts";

// "Ask Claude" in the top bar of Code: the checkout's chat beside the code, in
// the right sidebar's place, with the open file or its selected lines on its
// message box.

type Canvas = ReturnType<typeof within>;

/** The sample Workspace with `chats`, the first its current one, no stored layout, and its files. */
const withChats = (...chats: Session[]) =>
  seeded((queryClient) => {
    const undo = seedSampleWorkspace(queryClient, { sessionId: chats[0]?.id ?? null });
    queryClient.setQueryData(sessionsQuery.queryKey, [...chats, ...sampleSessions]);
    queryClient.setQueryData(layoutQueryKey({ workspaceId: sampleWorkspace.id }), null);
    const checkout = { workspaceId: sampleWorkspace.id };
    seedCheckoutFiles(queryClient, checkout);
    seedGit(queryClient, sampleWorkspace.id, mixedStatus);
    for (const file of [longFile, editedFile]) {
      queryClient.setQueryData(fileKey(checkout, file.path), file);
    }
    return undo;
  });

/** Its one chat, idle: its message box can send. */
const withAnIdleChat = withChats(olderChat);

/** A file longer than any screen here. */
const longFile = {
  path: "src/count-lines.ts",
  content: Array.from({ length: 200 }, (_, line) => `export const line${line + 1} = 1;\n`).join(""),
  unshown: null,
  hash: "2".repeat(64),
};

/** The file the working chat edits. */
const editedFile = {
  ...longFile,
  path: "apps/web/src/chats/composer.tsx",
  content: '<div className="px-3 pt-2 pb-3">\n',
};

const resetComposers = () => useComposerStore.setState(useComposerStore.getInitialState());

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
  loaders: [async () => void (await monacoReady())],
  beforeEach: () => {
    resetComposers();
    return resetComposers;
  },
});

const at = (search: string) =>
  appAt(`/projects/loom/workspaces/${sampleWorkspace.id}/code${search}`);

const chatBeside = (canvas: Canvas) => canvas.findByRole("complementary", { name: "Chat" });
const rightSidebar = (canvas: Canvas) => canvas.queryByRole("region", { name: "Right sidebar" });
const askClaude = (canvas: Canvas) => canvas.findByRole("button", { name: "Ask Claude" });

const widthOf = (element: HTMLElement) => Math.round(element.getBoundingClientRect().width);

/** The chat's width: 25rem, and at most 42 % of the room that Code and it share. */
const chatWidth = (canvas: Canvas) =>
  Math.round(
    Math.min(400, 0.42 * canvas.getByRole("main").closest("[data-page-and-beside]")!.clientWidth),
  );

/** What is attached to the message, by its labels. */
async function attached(chat: HTMLElement): Promise<string[]> {
  await within(chat).findByRole("textbox", { name: "Message" });
  const list = within(chat).queryByRole("list", { name: "Context" });
  return list
    ? within(list)
        .getAllByRole("listitem")
        .map((chip) => chip.textContent ?? "")
    : [];
}

/**
 * The Workspace's chat opens beside the open file, which is on its message box
 * and can be left out. Closing it brings the right sidebar back as it was, with
 * the folders that were open.
 */
export const WithAFile = meta.story({
  ...at("?tab=file:src/app.ts"),
  beforeEach: withAnIdleChat,
  play: async ({ canvas, canvasElement, userEvent, step }) => {
    const rows = () =>
      [
        ...(canvasElement
          .querySelector("file-tree-container")
          ?.shadowRoot?.querySelectorAll<HTMLElement>("[data-item-path]") ?? []),
      ].map((row) => row.dataset.itemPath);
    await waitFor(() => expect(rows()).toContain("src/"));
    await expect(rows()).not.toContain("src/count-lines.ts");
    canvasElement
      .querySelector("file-tree-container")!
      .shadowRoot!.querySelector<HTMLElement>('[data-item-path="src/"]')!
      .click();
    await waitFor(() => expect(rows()).toContain("src/count-lines.ts"));

    const button = await askClaude(canvas);
    await step("Opens the Workspace's chat in the right sidebar's place", async () => {
      await userEvent.click(button);
      const chat = await chatBeside(canvas);
      await expect(within(chat).getByRole("heading", { level: 2 })).toHaveTextContent(
        olderChat.title,
      );
      await expect(widthOf(chat)).toBe(chatWidth(canvas));
      await expect(rightSidebar(canvas)).toBeNull();
      await expect(button).toHaveAttribute("aria-pressed", "true");
      await expect(canvas.getByRole("tab", { name: "app.ts", selected: true })).toBeVisible();
    });
    await step("Names the file, which can be left out", async () => {
      const chat = await chatBeside(canvas);
      await expect(await attached(chat)).toEqual(["app.ts"]);
      await waitFor(() =>
        expect(within(chat).getByRole("textbox", { name: "Message" })).toHaveFocus(),
      );
      await userEvent.click(within(chat).getByRole("button", { name: "Remove app.ts" }));
      await expect(await attached(chat)).toEqual([]);
    });
    await step("Closes, and the right sidebar is as it was", async () => {
      await userEvent.click(canvas.getByRole("button", { name: "Close the chat" }));
      await waitFor(() => expect(rightSidebar(canvas)).toBeVisible());
      await expect(canvas.queryByRole("complementary", { name: "Chat" })).toBeNull();
      await waitFor(() => expect(rows()).toContain("src/count-lines.ts"));
      await expect(button).toHaveFocus();
    });
    // Open again, for the picture.
    await userEvent.click(button);
    await expect(await attached(await chatBeside(canvas))).toEqual(["app.ts"]);
  },
});

/** Selects lines of the open file, as the person would by dragging over them. */
async function select(path: string, first: number, last: number) {
  const monaco = peekMonaco()!;
  const editor = await waitFor(() => {
    const found = monaco.editor
      .getEditors()
      .find((candidate) => candidate.getModel()?.uri.path.endsWith(`/${path}`));
    expect(found).toBeDefined();
    return found!;
  });
  editor.focus();
  editor.setSelection(new monaco.Selection(first, 1, last, 12));
  return editor;
}

/** Selected lines go in the file's place, and take the place of what an earlier press attached. */
export const WithSelectedLines = meta.story({
  ...at(`?tab=file:${longFile.path}`),
  beforeEach: withAnIdleChat,
  play: async ({ canvas, userEvent }) => {
    const button = await askClaude(canvas);
    await canvas.findByTestId("editor-status");
    await userEvent.click(button);
    await expect(await attached(await chatBeside(canvas))).toEqual(["count-lines.ts"]);
    // Esc closes it, as a quiet way back.
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(rightSidebar(canvas)).toBeVisible());

    await select(longFile.path, 4, 9);
    await waitFor(() => expect(canvas.getByTestId("editor-status")).toHaveTextContent("selected"));
    await userEvent.click(button);
    await waitFor(async () =>
      expect(await attached(await chatBeside(canvas))).toEqual(["count-lines.ts:4–9"]),
    );
  },
});

/** Esc closes it from its message box too, and what is written there is kept. */
export const EscInTheMessageBox = meta.story({
  ...at("?tab=file:src/app.ts"),
  beforeEach: withAnIdleChat,
  play: async ({ canvas, userEvent }) => {
    const button = await askClaude(canvas);
    await userEvent.click(button);
    const words = await within(await chatBeside(canvas)).findByRole("textbox", { name: "Message" });
    await userEvent.type(words, "Shorten it");
    await pressEsc();
    await waitFor(() => expect(canvas.queryByRole("complementary", { name: "Chat" })).toBeNull());
    await userEvent.click(button);
    await expect(
      await within(await chatBeside(canvas)).findByRole("textbox", { name: "Message" }),
    ).toHaveTextContent("Shorten it");
  },
});

/** The same from Search, without a mouse: the selection in the editor holds. */
export const FromSearch = meta.story({
  ...at(`?tab=file:${longFile.path}`),
  beforeEach: withAnIdleChat,
  play: async ({ canvas, userEvent }) => {
    await askClaude(canvas);
    await canvas.findByTestId("editor-status");
    await select(longFile.path, 4, 4);
    await userEvent.keyboard("{Control>}k{/Control}");
    await userEvent.type(await screen.findByRole("combobox"), "ask claude");
    await userEvent.click(
      await screen.findByRole("option", { name: /^Ask Claude about the code/ }),
    );
    const chat = await chatBeside(canvas);
    await expect(await attached(chat)).toEqual(["count-lines.ts:4"]);
    await waitFor(() =>
      expect(within(chat).getByRole("textbox", { name: "Message" })).toHaveFocus(),
    );
  },
});

/** Asked again while the chat shows: the lines selected since are on its message box, which goes on. */
export const FromSearchWhileItShows = meta.story({
  ...at(`?tab=file:${longFile.path}`),
  beforeEach: withAnIdleChat,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await askClaude(canvas));
    const chat = await chatBeside(canvas);
    await canvas.findByTestId("editor-status");
    await select(longFile.path, 4, 9);
    await userEvent.keyboard("{Control>}k{/Control}");
    await userEvent.type(await screen.findByRole("combobox"), "ask claude");
    await userEvent.click(
      await screen.findByRole("option", { name: /^Ask Claude about the code/ }),
    );
    await waitFor(async () => expect(await attached(chat)).toEqual(["count-lines.ts:4–9"]));
    await waitFor(() =>
      expect(within(chat).getByRole("textbox", { name: "Message" })).toHaveFocus(),
    );
  },
});

/** The Workspace's chat at work: its Transcript goes on beside the code, and Stop is at hand. */
export const WhileClaudeWorks = meta.story({
  ...at("?tab=file:src/app.ts"),
  beforeEach: withChats(workingChat, olderChat),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await askClaude(canvas));
    const chat = within(await chatBeside(canvas));
    await expect(chat.getByRole("heading", { level: 2 })).toHaveTextContent(workingChat.title);
    await expect(await chat.findByRole("log", { name: "Transcript" })).toBeVisible();
    await expect(chat.getByRole("button", { name: "Stop" })).toBeEnabled();
    // The file on the message box is no message yet: Send comes with the words.
    await expect(chat.getByRole("list", { name: "Context" })).toHaveTextContent("app.ts");
    await expect(chat.queryByRole("button", { name: "Send" })).toBeNull();
    const words = chat.getByRole("textbox", { name: "Message" });
    await userEvent.type(words, "Shorten it");
    await expect(chat.getByRole("button", { name: "Send" })).toBeEnabled();
    await userEvent.clear(words);
    await expect(chat.queryByRole("button", { name: "Send" })).toBeNull();
  },
});

/** Nothing the top bar says is cut off. */
async function wayIsWhole(canvas: Canvas) {
  const crumbs = canvas.getByRole("navigation", { name: "Breadcrumb" });
  await expect(crumbs).toHaveTextContent("Make Loom fit a phone/Code");
  for (const step of within(crumbs).getAllByRole("listitem")) {
    await expect(step.scrollWidth).toBeLessThanOrEqual(step.clientWidth);
  }
}

/**
 * A window 1024 px wide with everything open: Loom's sidebar, and the chat or
 * the right sidebar. The top bar still says the whole way to the code, and
 * the chat leaves the code the larger part.
 */
export const InASmallWindow = meta.story({
  ...at("?tab=file:src/app.ts"),
  globals: { viewport: { value: "small-window" } },
  beforeEach: withAnIdleChat,
  play: async ({ canvas, userEvent }) => {
    const button = await askClaude(canvas);
    await waitFor(() => expect(rightSidebar(canvas)).toBeVisible());
    await wayIsWhole(canvas);
    await userEvent.click(button);
    const chat = await chatBeside(canvas);
    await expect(widthOf(chat)).toBe(chatWidth(canvas));
    await wayIsWhole(canvas);
    await expect(await attached(chat)).toEqual(["app.ts"]);
  },
});

/** The same window before it is asked: both sidebars, and Ask Claude in the top bar. */
export const BothSidebarsInASmallWindow = meta.story({
  ...at("?tab=file:src/app.ts"),
  globals: { viewport: { value: "small-window" } },
  beforeEach: withAnIdleChat,
  play: async ({ canvas }) => {
    await expect(await askClaude(canvas)).toBeVisible();
    await waitFor(() => expect(rightSidebar(canvas)).toBeVisible());
    await wayIsWhole(canvas);
  },
});

/**
 * A right sidebar that was hidden stays so when the chat closes. With the room
 * for it the chat is 25rem wide.
 */
export const OverAHiddenRightSidebar = meta.story({
  ...at("?tab=file:src/app.ts"),
  beforeEach: withAnIdleChat,
  play: async ({ canvas, userEvent }) => {
    const button = await askClaude(canvas);
    useSidebar.setState({ hidden: true });
    useRightSidebar.setState({ hidden: true });
    await userEvent.click(button);
    const chat = await chatBeside(canvas);
    await waitFor(() => expect(widthOf(chat)).toBe(400));
    await userEvent.click(button);
    await waitFor(() => expect(canvas.queryByRole("complementary", { name: "Chat" })).toBeNull());
    await expect(rightSidebar(canvas)).toBeNull();
  },
});

/** Files and Changes come back over the chat when the person asks for them. */
export const BackToTheRightSidebar = meta.story({
  ...at("?tab=file:src/app.ts"),
  beforeEach: withAnIdleChat,
  play: async ({ canvas, userEvent, step }) => {
    const button = await askClaude(canvas);
    const noChat = () =>
      waitFor(() => expect(canvas.queryByRole("complementary", { name: "Chat" })).toBeNull());
    const section = (name: RegExp) =>
      within(canvas.getByRole("region", { name: "Right sidebar" })).getByRole("button", { name });
    await step("From the top bar", async () => {
      await userEvent.click(button);
      await chatBeside(canvas);
      await userEvent.click(canvas.getByRole("button", { name: "Show the right sidebar" }));
      await noChat();
      await expect(rightSidebar(canvas)).toBeVisible();
    });
    await step("From the keyboard, which goes on there", async () => {
      await userEvent.click(button);
      await chatBeside(canvas);
      await userEvent.keyboard("{Alt>}g{/Alt}");
      await noChat();
      await waitFor(() => expect(section(/^Changes/)).toHaveFocus());
    });
    await step("From the status line", async () => {
      await userEvent.click(section(/^Files/));
      await userEvent.click(button);
      await chatBeside(canvas);
      await userEvent.click(canvas.getByRole("button", { name: /5 changes$/ }));
      await noChat();
      await expect(section(/^Changes/)).toHaveAttribute("aria-pressed", "true");
    });
  },
});

/** Opens the file of the working chat's one edit, from its line in the Transcript. */
async function openEditedFile(canvas: Canvas, userEvent: { click(on: Element): Promise<void> }) {
  const chat = within(await chatBeside(canvas));
  await openSteps(chat, userEvent);
  await userEvent.click(await chat.findByRole("button", { name: /^Edited composer\.tsx/ }));
  await userEvent.click(await chat.findByRole("button", { name: "Open file" }));
}

/** A file opened from the chat shows beside it. Back returns to the file from before. */
export const AFileFromTheChat = meta.story({
  ...at("?tab=file:src/app.ts"),
  beforeEach: withChats(workingChat, olderChat),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await askClaude(canvas));
    await openEditedFile(canvas, userEvent);
    await canvas.findByRole("tab", { name: "composer.tsx", selected: true });
    await expect(canvas.getByRole("complementary", { name: "Chat" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await canvas.findByRole("tab", { name: "app.ts", selected: true });
    await expect(canvas.getByRole("complementary", { name: "Chat" })).toBeVisible();
  },
});

/** Shows that the address names the open file: its place in it is in the status line, and Save and Ask Claude know it. */
async function knowsTheFile(canvas: Canvas) {
  await expect(await canvas.findByTestId("editor-status")).toHaveTextContent(/^Ln/);
}

/** "Code" in the tree, pressed where the person is in it: the file and the chat stay. */
export const CodeAgainFromTheTree = meta.story({
  ...at("?tab=file:src/app.ts"),
  beforeEach: withAnIdleChat,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await askClaude(canvas));
    const chat = await chatBeside(canvas);
    await knowsTheFile(canvas);
    const rows = within(canvas.getByRole("list", { name: `In ${sampleWorkspace.title}` }));
    await userEvent.click(rows.getByRole("link", { name: "Code" }));
    // As long as the page takes to follow it.
    await new Promise((resolve) => setTimeout(resolve, 300));
    await expect(chat).toBeInTheDocument();
    await expect(chat).toBeVisible();
    await expect(canvas.getByRole("tab", { name: "app.ts", selected: true })).toBeVisible();
    await knowsTheFile(canvas);
  },
});

/** The same from Search, for a Project's code. */
export const CodeAgainFromSearch = meta.story({
  ...appAt("/projects/loom/code?tab=file:src/app.ts&chat=new"),
  beforeEach: seeded((queryClient) => {
    queryClient.setQueryData(layoutQueryKey({ projectId: "loom" }), null);
    seedCheckoutFiles(queryClient, { projectId: "loom" });
  }),
  play: async ({ canvas, userEvent }) => {
    const chat = await chatBeside(canvas);
    await expect(await canvas.findByText("Read only")).toBeVisible();
    await userEvent.keyboard("{Control>}k{/Control}");
    await userEvent.type(await screen.findByRole("combobox"), "code");
    await userEvent.click(await screen.findByRole("option", { name: /^Code\s*loom-reimagined/ }));
    await waitFor(() => expect(screen.queryByRole("combobox")).toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 300));
    await expect(chat).toBeInTheDocument();
    await expect(canvas.getByText("Read only")).toBeVisible();
  },
});

/** Back, from a file the chat opened in a Code with nothing open: the file stays, and Code knows it. */
export const BackFromTheFirstFile = meta.story({
  ...at("?tab=file:src/app.ts"),
  beforeEach: withChats(workingChat, olderChat),
  play: async ({ canvas, userEvent }) => {
    const tab = await canvas.findByRole("tab", { name: "app.ts", selected: true });
    await userEvent.click(within(tab).getByTitle("Close"));
    await waitFor(() => expect(canvas.queryByRole("tab")).toBeNull());
    await userEvent.click(await askClaude(canvas));
    await openEditedFile(canvas, userEvent);
    await canvas.findByRole("tab", { name: "composer.tsx", selected: true });
    await knowsTheFile(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(canvas.getByRole("button", { name: "Forward" })).toBeEnabled());
    await expect(canvas.getByRole("tab", { name: "composer.tsx", selected: true })).toBeVisible();
    await knowsTheFile(canvas);
    await expect(canvas.getByRole("complementary", { name: "Chat" })).toBeVisible();
  },
});

/** On a phone, where it covers the file, the chat makes way for it. */
export const AFileFromTheChatOnAPhone = meta.story({
  ...at("?tab=file:src/app.ts"),
  globals: { viewport: { value: "phone" } },
  beforeEach: withChats(workingChat, olderChat),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await askClaude(canvas));
    await openEditedFile(canvas, userEvent);
    const crumbs = canvas.getByRole("navigation", { name: "Breadcrumb" });
    await waitFor(() => expect(within(crumbs).getByText("composer.tsx")).toBeVisible());
    await expect(canvas.queryByRole("complementary", { name: "Chat" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await chatBeside(canvas);
  },
});

/** A new chat in the Workspace, about the same file; it has its own page too. */
export const ANewChat = meta.story({
  ...at("?tab=file:src/app.ts"),
  beforeEach: withAnIdleChat,
  play: async ({ canvas, userEvent, step }) => {
    await userEvent.click(await askClaude(canvas));
    await step("Takes the chat's place, with the file", async () => {
      const chat = await chatBeside(canvas);
      await userEvent.click(within(chat).getByRole("button", { name: "New chat" }));
      await expect(
        await within(chat).findByRole("heading", { name: "New chat", level: 2 }),
      ).toBeVisible();
      await within(chat).findByRole("form", { name: "Start a chat" });
      await expect(await attached(chat)).toEqual(["app.ts"]);
    });
    await step("Isn't left on the other chat's message box", () =>
      expect(useComposerStore.getState().chips[olderChat.id]).toEqual([]),
    );
  },
});

/** The Workspace's older chat, from the name of the one that shows: the file goes along, and what is asked next too. */
export const TurningToAnOlderChat = meta.story({
  ...at(`?tab=file:${longFile.path}`),
  beforeEach: withChats(workingChat, olderChat),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await askClaude(canvas));
    const chat = await chatBeside(canvas);
    await userEvent.click(within(chat).getByRole("button", { name: workingChat.title }));
    // The Workspace's own, and none of its Project's.
    const list = await screen.findByRole("listbox", { name: "Chats" });
    await expect(within(list).getAllByRole("option")).toHaveLength(3);
    await userEvent.click(within(list).getByRole("option", { name: new RegExp(olderChat.title) }));
    const turned = () => within(chat).findByRole("heading", { name: olderChat.title, level: 2 });
    await turned();
    await expect(await attached(chat)).toEqual(["count-lines.ts"]);

    await canvas.findByTestId("editor-status");
    await select(longFile.path, 4, 9);
    await userEvent.keyboard("{Control>}k{/Control}");
    await userEvent.type(await screen.findByRole("combobox"), "ask claude");
    await userEvent.click(
      await screen.findByRole("option", { name: /^Ask Claude about the code/ }),
    );
    await waitFor(async () => expect(await attached(chat)).toEqual(["count-lines.ts:4–9"]));
    await turned();
  },
});

/** The chat as a page of its own, with the file still on its message box; Back returns to both. */
export const OpenedAsAPage = meta.story({
  ...at("?tab=file:src/app.ts"),
  beforeEach: withAnIdleChat,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await askClaude(canvas));
    const chat = await chatBeside(canvas);
    await userEvent.click(within(chat).getByRole("link", { name: "Open the chat as a page" }));
    await expect(
      await canvas.findByRole("heading", { name: sampleWorkspace.title, level: 1 }),
    ).toBeVisible();
    await expect(await canvas.findByRole("list", { name: "Context" })).toHaveTextContent("app.ts");
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await chatBeside(canvas);
    await expect(await canvas.findByRole("tab", { name: "app.ts", selected: true })).toBeVisible();
  },
});

/** A chat the Project will have, once its first message is sent. */
const startedChat = sampleSessions[1] as Session;

/**
 * In a Project it is a Chat of the Project: a new one the first time, which
 * stays beside the code once it has started, and opens there again.
 */
export const AProjectsChat = meta.story({
  ...appAt("/projects/loom/code?tab=file:src/app.ts"),
  beforeEach: [
    seeded((queryClient) => {
      queryClient.setQueryData(sessionsQuery.queryKey, []);
      queryClient.setQueryData(layoutQueryKey({ projectId: "loom" }), null);
      seedCheckoutFiles(queryClient, { projectId: "loom" });
      queryClient.setMutationDefaults(orpc.session.create.mutationKey(), {
        mutationFn: async (input: Parameters<typeof client.session.create>[0]) => {
          await expect(input).toMatchObject({
            projectId: "loom",
            text: "@src/app.ts\n\nWhat is this for?",
          });
          return startedChat;
        },
      });
    }),
    () => {
      rememberChat({ projectId: "loom" }, null);
      return () => rememberChat({ projectId: "loom" }, null);
    },
  ],
  play: async ({ canvas, userEvent }) => {
    const button = await askClaude(canvas);
    await userEvent.click(button);
    const chat = await chatBeside(canvas);
    await within(chat).findByRole("form", { name: "Start a Chat" });
    await expect(await attached(chat)).toEqual(["app.ts"]);
    await userEvent.type(
      within(chat).getByRole("textbox", { name: "Message" }),
      "What is this for?{Enter}",
    );
    const title = () => within(chat).findByRole("heading", { name: startedChat.title, level: 2 });
    await expect(await title()).toBeVisible();
    await within(chat).findByRole("form", { name: "Send a message" });
    await expect(await attached(chat)).toEqual([]);
    await expect(canvas.getByRole("tab", { name: "app.ts", selected: true })).toBeVisible();

    await userEvent.click(button);
    await waitFor(() => expect(rightSidebar(canvas)).toBeVisible());
    await userEvent.click(button);
    await expect(
      within(await chatBeside(canvas)).getByRole("heading", { name: startedChat.title }),
    ).toBeVisible();
  },
});

/** Gone to another Project's code while a chat starts beside this one's: it doesn't open there. */
export const LeavingWhileAChatStarts = meta.story({
  ...appAt("/projects/loom/code?tab=file:src/app.ts&chat=new"),
  play: async ({ canvas, loaded, userEvent }) => {
    const queryClient = loaded.queryClient as QueryClient;
    const answer = Promise.withResolvers<Session>();
    queryClient.setQueryData(sessionsQuery.queryKey, []);
    queryClient.setMutationDefaults(orpc.session.create.mutationKey(), {
      mutationFn: () => answer.promise,
    });
    const chat = await chatBeside(canvas);
    await userEvent.type(
      await within(chat).findByRole("textbox", { name: "Message" }),
      "What is this for?{Enter}",
    );
    const code = within(canvas.getByRole("list", { name: "Projects" })).getAllByRole("link", {
      name: "Code",
    });
    await userEvent.click(code.at(-1)!);
    const crumbs = canvas.getByRole("navigation", { name: "Breadcrumb" });
    await waitFor(() => expect(crumbs).toHaveTextContent("loom-docs/Code"));
    await expect(await canvas.findByRole("tab", { name: "README.md" })).toBeVisible();
    answer.resolve(startedChat);
    await canvas.findByRole("link", { name: startedChat.title });
    await expect(canvas.queryByRole("complementary", { name: "Chat" })).toBeNull();
    await expect(crumbs).toHaveTextContent("loom-docs/Code");
  },
});

/** The address names a chat the Workspace doesn't have: the way to a new one stays. */
export const AnUnknownChat = meta.story({
  ...at("?tab=file:src/app.ts&chat=gone"),
  beforeEach: withAnIdleChat,
  play: async ({ canvas }) => {
    const chat = within(await chatBeside(canvas));
    await expect(await chat.findByText(/That chat isn't in this Workspace/)).toBeVisible();
    await expect(chat.getByRole("button", { name: "New chat" })).toBeVisible();
  },
});

/** On a phone the chat takes the screen, and Back returns to the file at the same place. */
export const OnAPhone = meta.story({
  ...at(`?tab=file:${longFile.path}`),
  globals: { viewport: { value: "phone" } },
  beforeEach: withAnIdleChat,
  play: async ({ canvas, canvasElement, userEvent, step }) => {
    const button = await askClaude(canvas);
    await canvas.findByTestId("editor-status");
    const editor = await select(longFile.path, 100, 103);
    // Monaco starts 5 px wide, with a letter to a line, and takes its place's size with the
    // next frame. Only then does a place in the file stay what it is.
    await waitFor(() =>
      expect(editor.getLayoutInfo().width).toBe(editor.getContainerDomNode().clientWidth),
    );
    editor.revealLineInCenter(100);
    await waitFor(() => expect(editor.getScrollTop()).toBeGreaterThan(500));
    const place = editor.getScrollTop();
    const code = canvas.getByRole("region", { name: "Code" });
    const page = canvasElement.ownerDocument.documentElement;

    await step("Opens over the file, with its lines", async () => {
      await userEvent.click(button);
      const chat = await chatBeside(canvas);
      await expect(await attached(chat)).toEqual(["count-lines.ts:100–103"]);
      const box = chat.getBoundingClientRect();
      await expect([box.left, box.width]).toEqual([0, 360]);
      await expect(Math.round(box.bottom)).toBe(page.clientHeight);
      await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
      await expect(code.closest("[inert]")).not.toBeNull();
    });
    await step("Back returns to the file", async () => {
      await userEvent.click(canvas.getByRole("button", { name: "Back" }));
      await waitFor(() => expect(canvas.queryByRole("complementary", { name: "Chat" })).toBeNull());
      await expect(canvas.getByRole("region", { name: "Code" })).toBe(code);
      await expect(code.closest("[inert]")).toBeNull();
      await expect(editor.getScrollTop()).toBe(place);
    });
    await step("Close does the same, and leaves no step behind", async () => {
      await userEvent.click(button);
      const chat = await chatBeside(canvas);
      await userEvent.click(within(chat).getByRole("button", { name: "Close the chat" }));
      await waitFor(() => expect(canvas.queryByRole("complementary", { name: "Chat" })).toBeNull());
      await expect(canvas.getByRole("button", { name: "Back" })).toBeDisabled();
    });
    // Open again, for the picture.
    await userEvent.click(button);
    await attached(await chatBeside(canvas));
  },
});
