import type { Page, Project } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, screen, waitFor, within } from "storybook/test";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import { textOf, writingOn, type Canvas, type Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { chats, ids } from "../../.storybook/sidebar-data.ts";
import { useComposerStore } from "../chats/composer-store.ts";
import { rememberChat } from "../chats/last-chat.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { orpc } from "../rpc/client.ts";
import {
  sampleWorkspace,
  seedSampleWorkspace,
  workingChat,
} from "../workspaces/workspace-samples.ts";
import {
  bullets,
  docOf,
  heading,
  line,
  lineWith,
  linkTo,
  pageIds,
  samplePage,
} from "./page-samples.ts";

// "Ask Claude" on a Page: a chat beside it, with the Page on its message box, and the
// words or blocks it was asked about.

const page = samplePage(pageIds.plan, "Beds for next year", 50, { icon: "🌱" });
const inAWorkspace = samplePage(pageIds.workspace, "Sources", 5, {
  workspaceId: sampleWorkspace.id,
});
const inAClosedOne = { ...inAWorkspace, workspaceId: ids.closed };
const text = docOf(
  heading(1, "The long bed"),
  line("Beans go where the peas were."),
  bullets(["Water them in June"], ["Tie them up"]),
  lineWith("More in ", linkTo(page.id)),
);

const idle = chats.find(({ title }) => title === "Explain the live stream")!;
const sent = fn(async (_input: unknown) => {});
const resetComposers = () => useComposerStore.setState(useComposerStore.getInitialState());

/** The story at the Page, where the Project's last chat is one that rests. */
function asking(here: Page, doc?: Parameters<typeof writingOn>[1]) {
  const story = writingOn(here, doc);
  return {
    ...story,
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      const undo = story.beforeEach({ loaded });
      const queryClient = loaded.queryClient as QueryClient;
      queryClient.setMutationDefaults(orpc.session.send.mutationKey(), { mutationFn: sent });
      rememberChat({ projectId: "loom" }, idle.id);
      return undo;
    },
  };
}
const inTheWorkspace = asking(inAWorkspace, text);
const phone = { viewport: { value: "phone" } };

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
  beforeEach: () => {
    sent.mockClear();
    resetComposers();
    return resetComposers;
  },
});

const chatBeside = (canvas: Canvas) => canvas.findByRole("complementary", { name: "Chat" });
const messageOf = (chat: HTMLElement) => within(chat).findByRole("textbox", { name: "Message" });
const attached = (chat: HTMLElement) =>
  within(within(chat).getByRole("list", { name: "Context" }))
    .getAllByRole("listitem")
    .map((chip) => chip.textContent);
const inTopBar = (canvas: Canvas) => canvas.findByRole("button", { name: "Ask Claude" });

/** Selects these words, which are in one piece. */
async function select(canvas: Canvas, words: string): Promise<void> {
  const written = await textOf(canvas);
  await waitFor(() => expect(written).toHaveTextContent(words));
  const letters = document.createTreeWalker(written, NodeFilter.SHOW_TEXT);
  while (letters.nextNode()) {
    const node = letters.currentNode as Text;
    const at = node.data.indexOf(words);
    if (at === -1) continue;
    written.focus();
    document.getSelection()!.setBaseAndExtent(node, at, node, at + words.length);
    return;
  }
  throw new Error(`“${words}” isn't in one piece`);
}

/** The Project's last chat opens beside the Page, which is on its message box and can be left out. */
export const FromTheTopBar = meta.story({
  ...asking(page, text),
  play: async ({ canvas, userEvent, step }) => {
    await textOf(canvas);
    const button = await inTopBar(canvas);
    await userEvent.click(button);
    const chat = await chatBeside(canvas);
    await expect(within(chat).getByRole("heading", { level: 2 })).toHaveTextContent(idle.title);
    await waitFor(async () => expect(await messageOf(chat)).toHaveFocus());
    await expect(attached(chat)).toEqual(["🌱Beds for next year"]);
    await expect(button).toHaveAttribute("aria-pressed", "true");
    // The Page stays there to be written.
    await expect(await textOf(canvas)).toHaveAttribute("contenteditable", "true");
    await step("The Page can be left out", async () => {
      await userEvent.click(
        within(chat).getByRole("button", { name: "Remove Beds for next year" }),
      );
      await expect(within(chat).queryByRole("list", { name: "Context" })).toBeNull();
    });
    await step("Closing it leaves the Page alone", async () => {
      await userEvent.click(within(chat).getByRole("button", { name: "Close the chat" }));
      await waitFor(() => expect(canvas.queryByRole("complementary", { name: "Chat" })).toBeNull());
      await waitFor(() => expect(button).toHaveFocus());
    });
  },
});

/** "@" in the chat beside the Page lists Pages and files there as well. */
export const MentioningBesideAPage = meta.story({
  ...asking(page, text),
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await userEvent.click(await inTopBar(canvas));
    const chat = await chatBeside(canvas);
    await userEvent.type(await messageOf(chat), "Compare it with @read");
    const list = await within(chat).findByRole("listbox");
    await expect(
      within(list)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Reading list", "README.md"]);
    const [inner, outer] = [list.getBoundingClientRect(), chat.getBoundingClientRect()];
    await expect(inner.left).toBeGreaterThanOrEqual(outer.left);
    await expect(inner.right).toBeLessThanOrEqual(outer.right);
    // The whole of it, with the edge around it.
    await expect(list.parentElement!.getBoundingClientRect().bottom).toBeLessThan(
      window.innerHeight,
    );
  },
});

/** Selected words go along, from the bar over them. */
export const WithSelectedWords = meta.story({
  ...asking(page, text),
  play: async ({ canvas, userEvent }) => {
    await select(canvas, "where the peas were");
    const bar = await canvas.findByRole("toolbar", { name: "Selected text" });
    await userEvent.click(within(bar).getByRole("button", { name: "Ask Claude about this" }));
    const chat = await chatBeside(canvas);
    await waitFor(async () => expect(await messageOf(chat)).toHaveFocus());
    await expect(attached(chat)).toEqual(["🌱Beds for next year", "“where the peas were”"]);
  },
});

/** They go with the message and are gone from the box; the Page is mentioned by it. */
export const SendingSelectedWords = WithSelectedWords.extend({
  play: async ({ canvas, userEvent }) => {
    await WithSelectedWords.input.play!({ canvas, userEvent } as never);
    const chat = await chatBeside(canvas);
    await userEvent.type(await messageOf(chat), "Which peas?{Enter}");
    await waitFor(() => expect(sent).toHaveBeenCalledOnce());
    await expect(sent.mock.calls[0]![0]).toEqual({
      sessionId: idle.id,
      text: "Which peas?",
      images: [],
      mentions: [{ pageId: page.id }],
      passages: [{ pageId: page.id, words: "where the peas were" }],
    });
    await expect(within(chat).queryByRole("list", { name: "Context" })).toBeNull();
  },
});

/** Asked again, about other words, in the chat that shows already: they take the first ones' place. */
export const AskingAgain = WithSelectedWords.extend({
  play: async ({ canvas, userEvent }) => {
    await WithSelectedWords.input.play!({ canvas, userEvent } as never);
    await select(canvas, "Water them in June");
    const bar = await canvas.findByRole("toolbar", { name: "Selected text" });
    await userEvent.click(within(bar).getByRole("button", { name: "Ask Claude about this" }));
    const chat = await chatBeside(canvas);
    await waitFor(async () => expect(await messageOf(chat)).toHaveFocus());
    await expect(attached(chat)).toEqual(["🌱Beds for next year", "“Water them in June”"]);
  },
});

/** A block's menu asks about the block, with what is in it. */
export const FromABlocksMenu = meta.story({
  ...asking(page, text),
  play: async ({ canvas, userEvent }) => {
    await select(canvas, "Tie them up");
    await userEvent.keyboard("{Escape}{Enter}");
    await userEvent.click(await screen.findByRole("menuitem", { name: "Ask Claude" }));
    const chat = await chatBeside(canvas);
    await waitFor(async () => expect(await messageOf(chat)).toHaveFocus());
    await expect(attached(chat)).toEqual(["🌱Beds for next year", "“Tie them up”"]);
  },
});

/** A Page without text offers it under the first line, until the first letter. */
export const OnAnEmptyPage = meta.story({
  ...asking(page),
  play: async ({ canvas }) => {
    await textOf(canvas);
    await expect(
      await canvas.findByRole("button", { name: "Ask Claude to write it" }),
    ).toBeVisible();
  },
});

export const AskingToWriteIt = OnAnEmptyPage.extend({
  play: async ({ canvas, userEvent }) => {
    const written = await textOf(canvas);
    const button = () => canvas.queryByRole("button", { name: "Ask Claude to write it" });
    await waitFor(() => expect(button()).toBeVisible());
    await userEvent.click(button()!);
    const chat = await chatBeside(canvas);
    await waitFor(async () => expect(await messageOf(chat)).toHaveFocus());
    await expect(attached(chat)).toEqual(["🌱Beds for next year"]);
    await userEvent.type(written, "B");
    await waitFor(() => expect(button()).toBeNull());
  },
});

/** A Workspace's Page is asked about in the Workspace's chat. */
export const InAWorkspace = meta.story({
  ...inTheWorkspace,
  beforeEach: ({ loaded }) => {
    const undo = inTheWorkspace.beforeEach({ loaded });
    const undoWorkspace = seedSampleWorkspace(loaded.queryClient as QueryClient);
    return () => {
      undoWorkspace();
      undo?.();
    };
  },
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await userEvent.click(await inTopBar(canvas));
    const chat = await chatBeside(canvas);
    await expect(within(chat).getByRole("heading", { level: 2 })).toHaveTextContent(
      workingChat.title,
    );
    await expect(
      within(chat).getByRole("link", { name: "Open the chat as a page" }),
    ).toHaveAttribute("href", expect.stringContaining(`/workspaces/${sampleWorkspace.id}`));
    await waitFor(() => expect(attached(chat)).toEqual(["Sources"]));
  },
});

/** Nothing more is said in a closed Workspace: a chat of the Project's is asked about its Page. */
export const InAClosedWorkspace = meta.story({
  ...asking(inAClosedOne, text),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await inTopBar(canvas));
    const chat = await chatBeside(canvas);
    await expect(within(chat).getByRole("heading", { level: 2 })).toHaveTextContent(idle.title);
    await expect(attached(chat)).toEqual(["Sources"]);
  },
});

const withoutARepository = asking(page);
/** A Project without a repository has no chats: nothing offers one. */
export const WithoutARepository = meta.story({
  ...withoutARepository,
  beforeEach: ({ loaded }) => {
    const undo = withoutARepository.beforeEach({ loaded });
    (loaded.queryClient as QueryClient).setQueryData<Project[]>(projectsQuery.queryKey, (all) =>
      all!.map((project) => (project.id === "loom" ? { ...project, path: null } : project)),
    );
    return undo;
  },
  play: async ({ canvas }) => {
    await textOf(canvas);
    await expect(canvas.queryByRole("button", { name: /Ask Claude/ })).toBeNull();
  },
});

/** On a phone the chat covers the Page, with the selected words on its message box. */
export const OnAPhone = WithSelectedWords.extend({
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await select(canvas, "where the peas were");
    const bar = await canvas.findByRole("toolbar", { name: "Selected text" });
    await userEvent.click(within(bar).getByRole("button", { name: "Ask Claude about this" }));
    const chat = await chatBeside(canvas);
    await messageOf(chat);
    await expect(attached(chat)).toEqual(["🌱Beds for next year", "“where the peas were”"]);
    await expect(Math.round(chat.getBoundingClientRect().width)).toBe(
      document.documentElement.clientWidth,
    );
  },
});

/** An empty Page on a phone. */
export const EmptyOnAPhone = OnAnEmptyPage.extend({ globals: phone });
