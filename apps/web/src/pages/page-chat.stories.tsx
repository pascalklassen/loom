import type { Page, Project, Session, TrashEntry, UndonePage } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, screen, waitFor, within } from "storybook/test";
import { gardenJobs } from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import { writtenIn } from "../../.storybook/message-box.ts";
import { textOf, writingOn, type Canvas, type Loaded } from "../../.storybook/page-story.ts";
import { pressEsc } from "../../.storybook/press-esc.ts";
import preview from "../../.storybook/preview.tsx";
import { chats, garden, ids } from "../../.storybook/sidebar-data.ts";
import {
  chatsSplittingAPage,
  gardenChats,
  sixTasks,
  specPage,
  tasksPage,
  tell,
} from "../chats/chat-samples.ts";
import { useComposerStore } from "../chats/composer-store.ts";
import { rememberChat } from "../chats/last-chat.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { client, orpc } from "../rpc/client.ts";
import { useSidebar } from "../shell/sidebar-store.ts";
import { trashQuery } from "../trash/trash-query.ts";
import {
  sampleWorkspace,
  seedSampleWorkspace,
  workingChat,
} from "../workspaces/workspace-samples.ts";
import { pagesQuery } from "./pages-query.ts";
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

// "Ask Claude" on a Page: a chat beside it, as high as the window, with the Page on its message box, and the
// words or blocks it was asked about.

const page = specPage;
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

/** How far the Page can be scrolled sideways, and where its column and the chat stand. */
function placesOf(canvas: Canvas, chat: HTMLElement) {
  const main: HTMLElement = canvas.getByRole("main");
  const article = main.querySelector("article")!;
  return {
    column: main,
    article,
    sideways: main.scrollWidth - main.clientWidth,
    chatStart: () => chat.getBoundingClientRect().left,
    /** Where the words end: the column has 3.5rem free after them. */
    wordsEnd: () => article.getBoundingClientRect().right - 56,
  };
}

/** The chat stands beside the Page: one with "Full width" keeps its width, and scrolls to what is under it. */
export const BesideAWidePage = meta.story({
  ...asking({ ...page, wide: true }, text),
  globals: { viewport: { value: "wide" } },
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    const width = () => canvas.getByRole("main").querySelector("article")!.offsetWidth;
    const before = width();
    await userEvent.click(await inTopBar(canvas));
    const { column, sideways, chatStart, wordsEnd } = placesOf(canvas, await chatBeside(canvas));
    await expect(width()).toBe(before);
    await expect(wordsEnd()).toBeGreaterThan(chatStart());
    column.scrollLeft = sideways;
    await expect(wordsEnd()).toBeLessThan(chatStart());
    column.scrollLeft = 0;
  },
});

const longLine =
  "The beans go in once the ground is warm, a hand apart, with a cane for each of the plants";

const caretEnd = () => document.getSelection()!.getRangeAt(0).getBoundingClientRect().right;

/** What is typed where the chat stands comes into sight. */
export const TypingUnderTheChat = meta.story({
  ...asking(page, docOf(line(longLine))),
  play: async ({ canvas, userEvent }) => {
    const written = await textOf(canvas);
    await userEvent.click(await inTopBar(canvas));
    const chat = await chatBeside(canvas);
    await waitFor(async () => expect(await messageOf(chat)).toHaveFocus());
    const { column, chatStart } = placesOf(canvas, chat);
    written.focus();
    const words = written.querySelector("p")!.firstChild!;
    document.getSelection()!.collapse(words, longLine.length);
    await expect(caretEnd()).toBeGreaterThan(chatStart());
    await userEvent.keyboard(".");
    await waitFor(() => expect(column.scrollLeft).toBeGreaterThan(0));
    await expect(caretEnd()).toBeLessThan(chatStart());
  },
});

/** With room in the Page's margin nothing is covered, and nothing scrolls sideways. */
export const InTheMargin = meta.story({
  ...asking(page, text),
  globals: { viewport: { value: "wide" } },
  play: async ({ canvas, userEvent }) => {
    useSidebar.setState({ hidden: true });
    await textOf(canvas);
    await userEvent.click(await inTopBar(canvas));
    const { sideways, chatStart, wordsEnd } = placesOf(canvas, await chatBeside(canvas));
    await expect(sideways).toBe(0);
    await expect(wordsEnd()).toBeLessThan(chatStart());
  },
});

/** Its edge is dragged to size, and moves with the arrow keys; a double-click resets it. */
export const DraggedWider = meta.story({
  ...asking(page, text),
  globals: { viewport: { value: "wide" } },
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await userEvent.click(await inTopBar(canvas));
    const chat = await chatBeside(canvas);
    const width = () => Math.round(chat.getBoundingClientRect().width);
    const edge = within(chat).getByRole("separator", { name: "Width of the chat" });
    await expect(width()).toBe(400);
    const { right } = chat.getBoundingClientRect();
    await userEvent.pointer([
      { keys: "[MouseLeft>]", target: edge, coords: { clientX: right - 400 } },
      { target: edge, coords: { clientX: right - 560 } },
      { keys: "[/MouseLeft]", target: edge, coords: { clientX: right - 560 } },
    ]);
    await waitFor(() => expect(width()).toBe(560));
    edge.focus();
    await userEvent.keyboard("{ArrowRight}");
    await waitFor(() => expect(width()).toBe(544));
    await userEvent.dblClick(edge);
    await waitFor(() => expect(width()).toBe(400));
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    await waitFor(() => expect(width()).toBe(432));
  },
});

/** Beside a Database, which stays at the View it shows. */
export const BesideADatabasesView = meta.story({
  ...gardenJobs({
    views: [{ name: "Table" }, { name: "By the bed" }],
  }),
  play: async ({ canvas, userEvent }) => {
    const second = () => canvas.findByRole("tab", { name: "By the bed", selected: true });
    await userEvent.click(await canvas.findByRole("tab", { name: "By the bed" }));
    await second();
    await userEvent.click(await inTopBar(canvas));
    await expect(await chatBeside(canvas)).toBeVisible();
    await expect(await second()).toBeVisible();
  },
});

/** Closing it leaves the View alone too. */
export const ClosedBesideADatabasesView = meta.story({
  ...gardenJobs({
    views: [{ name: "Table" }, { name: "By the bed" }],
  }),
  play: async ({ canvas, userEvent }) => {
    const second = () => canvas.findByRole("tab", { name: "By the bed", selected: true });
    await userEvent.click(await canvas.findByRole("tab", { name: "By the bed" }));
    await second();
    await userEvent.click(await inTopBar(canvas));
    const chat = await chatBeside(canvas);
    await userEvent.click(within(chat).getByRole("button", { name: "Close the chat" }));
    await waitFor(() => expect(canvas.queryByRole("complementary", { name: "Chat" })).toBeNull());
    await expect(await second()).toBeVisible();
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

/** Esc in the message box closes only the list that "@" opened, and the next one the chat. */
export const EscInTheMessageBox = meta.story({
  ...asking(page, text),
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await userEvent.click(await inTopBar(canvas));
    const chat = await chatBeside(canvas);
    await userEvent.type(await messageOf(chat), "Compare it with @read");
    await within(chat).findByRole("listbox");
    await pressEsc();
    await waitFor(() => expect(within(chat).queryByRole("listbox")).toBeNull());
    await expect(await messageOf(chat)).toHaveFocus();
    await pressEsc();
    await waitFor(() => expect(canvas.queryByRole("complementary", { name: "Chat" })).toBeNull());
  },
});

/** What is written while a chat starts beside the Page goes on in it, with the caret where it was. */
export const GoingOnBesideAPage = meta.story({
  ...asking(page, text),
  play: async ({ canvas, loaded, userEvent }) => {
    const answer = Promise.withResolvers<Session>();
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.session.create.mutationKey(), {
      mutationFn: () => answer.promise,
    });
    await textOf(canvas);
    await userEvent.click(await inTopBar(canvas));
    const chat = await chatBeside(canvas);
    await userEvent.click(within(chat).getByRole("button", { name: "New chat" }));
    await within(chat).findByRole("heading", { name: "New chat", level: 2 });
    await userEvent.type(await messageOf(chat), "Which peas?{Enter}");
    await userEvent.keyboard("And beans{ArrowLeft>5/}");
    answer.resolve(idle);
    await within(chat).findByRole("heading", { name: idle.title, level: 2 });
    await waitFor(async () => expect(await messageOf(chat)).toHaveFocus());
    await userEvent.keyboard("which ");
    await expect(writtenIn(await messageOf(chat))).toBe("And which beans");
  },
});

/** Opens the list of chats under the name of the one that shows. */
async function openChats(canvas: Canvas, userEvent: { click: (on: Element) => Promise<void> }) {
  const chat = await chatBeside(canvas);
  await userEvent.click(within(chat).getByRole("button", { name: idle.title }));
  return screen.findByRole("listbox", { name: "Chats" });
}
const chatsIn = (list: HTMLElement) =>
  within(list)
    .getAllByRole("option")
    .map((option) => option.querySelector("span[title]")?.getAttribute("title") ?? "New chat");

/** The chat's name opens the Project's others, the one last at work first, with a new one on top. */
export const OtherChats = meta.story({
  ...asking(page, text),
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await userEvent.click(await inTopBar(canvas));
    const list = await openChats(canvas, userEvent);
    await expect(chatsIn(list)).toEqual(["New chat", ...chats.map(({ title }) => title)]);
    // Enter alone would change nothing.
    await expect(within(list).getByRole("option", { selected: true })).toHaveTextContent(
      idle.title,
    );
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Find a chat" })).toHaveFocus(),
    );
  },
});

export const OtherChatsInGerman = OtherChats.extend({
  globals: { language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await userEvent.click(await canvas.findByRole("button", { name: "Claude fragen" }));
    const chat = await chatBeside(canvas);
    await userEvent.click(within(chat).getByRole("button", { name: idle.title }));
    await expect(await screen.findByRole("combobox", { name: "Chat finden" })).toBeVisible();
    await expect(screen.getByRole("option", { name: "Neuer Chat" })).toBeVisible();
  },
});

/** On a phone too, where the list waits for a thumb and no keyboard comes up over it. */
export const OtherChatsOnAPhone = meta.story({
  ...asking(page, text),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await userEvent.click(await inTopBar(canvas));
    const list = await openChats(canvas, userEvent);
    const box = list.getBoundingClientRect();
    await expect(box.left).toBeGreaterThanOrEqual(0);
    await expect(box.right).toBeLessThanOrEqual(window.innerWidth);
    await expect(screen.getByRole("combobox", { name: "Find a chat" })).not.toHaveFocus();
  },
});

/** What is typed narrows them, and Enter takes the first. */
export const FindingAChat = meta.story({
  ...asking(page, text),
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await userEvent.click(await inTopBar(canvas));
    const list = await openChats(canvas, userEvent);
    const field = screen.getByRole("combobox", { name: "Find a chat" });
    await userEvent.type(field, "flaky");
    await expect(chatsIn(list)).toEqual(["Run the flaky test"]);
    await userEvent.keyboard("{Enter}");
    const chat = await chatBeside(canvas);
    await within(chat).findByRole("heading", { name: "Run the flaky test", level: 2 });
    await waitFor(async () => expect(await messageOf(chat)).toHaveFocus());
    await expect(attached(chat)).toEqual(["🌱Beds for next year"]);
  },
});

export const NoChatOfThatName = meta.story({
  ...asking(page, text),
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await userEvent.click(await inTopBar(canvas));
    const list = await openChats(canvas, userEvent);
    await userEvent.type(screen.getByRole("combobox", { name: "Find a chat" }), "slugs");
    await expect(within(list).getByRole("option")).toHaveTextContent("No chat has that name");
  },
});

/** Esc puts the list away, and the chat stays. */
export const ClosingTheListOfChats = meta.story({
  ...asking(page, text),
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await userEvent.click(await inTopBar(canvas));
    await openChats(canvas, userEvent);
    await pressEsc();
    await waitFor(() => expect(screen.queryByRole("listbox", { name: "Chats" })).toBeNull());
    await expect(await chatBeside(canvas)).toBeVisible();
  },
});

/** The Project's only chat has nothing to turn to but a new one, whose button is there. */
export const TheOnlyChat = meta.story({
  ...asking(page, text),
  play: async ({ canvas, loaded, userEvent }) => {
    (loaded.queryClient as QueryClient).setQueryData<Session[]>(sessionsQuery.queryKey, [idle]);
    await textOf(canvas);
    await userEvent.click(await inTopBar(canvas));
    const chat = await chatBeside(canvas);
    await expect(within(chat).getByRole("heading", { level: 2 })).toHaveTextContent(idle.title);
    await expect(within(chat).queryByRole("button", { name: idle.title })).toBeNull();
    await expect(within(chat).getByRole("button", { name: "New chat" })).toBeVisible();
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
      attachments: [],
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

/** Turned to another chat, or a new one, the selected words go along, and none stay behind. */
export const TurningToAnotherChat = WithSelectedWords.extend({
  play: async ({ canvas, userEvent, step }) => {
    await WithSelectedWords.input.play!({ canvas, userEvent } as never);
    const both = ["🌱Beds for next year", "“where the peas were”"];
    const chat = await chatBeside(canvas);
    const turnedTo = (name: string) => within(chat).findByRole("heading", { name, level: 2 });
    await step("To an older one", async () => {
      const list = await openChats(canvas, userEvent);
      await userEvent.click(within(list).getByRole("option", { name: /^Run the flaky test/ }));
      await turnedTo("Run the flaky test");
      await waitFor(async () => expect(await messageOf(chat)).toHaveFocus());
      await expect(attached(chat)).toEqual(both);
      await expect(useComposerStore.getState().chips[idle.id]).toEqual([]);
    });
    await step("To a new one", async () => {
      await userEvent.click(within(chat).getByRole("button", { name: "Run the flaky test" }));
      await userEvent.click(await screen.findByRole("option", { name: "New chat" }));
      await turnedTo("New chat");
      await waitFor(async () => expect(await messageOf(chat)).toHaveFocus());
      await expect(attached(chat)).toEqual(both);
    });
    await step("Asked again later, the last one that was there opens", async () => {
      await userEvent.click(within(chat).getByRole("button", { name: "Close the chat" }));
      await waitFor(() => expect(canvas.queryByRole("complementary", { name: "Chat" })).toBeNull());
      await userEvent.click(await inTopBar(canvas));
      await expect(
        within(await chatBeside(canvas)).getByRole("heading", { level: 2 }),
      ).toHaveTextContent("Run the flaky test");
    });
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

const inGarden = { ...page, projectId: garden.id };
const { sowing } = gardenChats;
const withoutARepository = asking(inGarden, text);
/** A Project without a repository has chats too: its last one opens. */
export const WithoutARepository = meta.story({
  ...withoutARepository,
  beforeEach: ({ loaded }) => {
    const undo = withoutARepository.beforeEach({ loaded });
    const queryClient = loaded.queryClient as QueryClient;
    queryClient.setQueryData<Project[]>(projectsQuery.queryKey, (all) => [...all!, garden]);
    queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, (all) => [...all!, sowing.session]);
    rememberChat({ projectId: garden.id }, sowing.session.id);
    return undo;
  },
  play: async ({ canvas, userEvent }) => {
    await select(canvas, "where the peas were");
    const bar = await canvas.findByRole("toolbar", { name: "Selected text" });
    await userEvent.click(within(bar).getByRole("button", { name: "Ask Claude about this" }));
    const chat = await chatBeside(canvas);
    await expect(within(chat).getByRole("heading", { level: 2 })).toHaveTextContent(
      sowing.session.title,
    );
    // Neither needs a file opened, so both stay.
    await waitFor(() =>
      expect(attached(chat)).toEqual(["🌱Beds for next year", "“where the peas were”"]),
    );
    await userEvent.type(await messageOf(chat), "Which peas?{Enter}");
    await waitFor(() => expect(sent).toHaveBeenCalledOnce());
    await expect(sent.mock.calls[0]![0]).toMatchObject({
      sessionId: sowing.session.id,
      mentions: [{ pageId: page.id }],
      passages: [{ pageId: page.id, words: "where the peas were" }],
    });
  },
});

/** On a phone the bar over the keyboard has it. The chat covers the Page, with the selected words on its message box. */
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
    // The keyboard goes, and the bar with it.
    await expect(canvas.queryByRole("toolbar")).toBeNull();
  },
});

/** The same about a block, from "⠿" in that bar. */
export const ABlockOnAPhone = meta.story({
  ...asking(page, text),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await select(canvas, "Tie them up");
    document.getSelection()!.collapseToEnd();
    await userEvent.click(await canvas.findByRole("button", { name: "This block" }));
    const panel = await canvas.findByRole("group", { name: "This block" });
    await userEvent.click(within(panel).getByRole("button", { name: "Ask Claude" }));
    const chat = await chatBeside(canvas);
    await expect(attached(chat)).toEqual(["🌱Beds for next year", "“Tie them up”"]);
    await expect(canvas.queryByRole("group", { name: "This block" })).toBeNull();
    await expect(canvas.queryByRole("toolbar")).toBeNull();
  },
});

/** The bar over the keyboard has room for it beside the looks and the link. */
export const InThePhonesBar = meta.story({
  ...asking(page, text),
  globals: phone,
  play: async ({ canvas }) => {
    await select(canvas, "where the peas were");
    const bar = await canvas.findByRole("toolbar", { name: "Selected text" });
    await expect(within(bar).getByRole("button", { name: "Ask Claude about this" })).toBeVisible();
    await expect(bar.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    await expect(bar.getBoundingClientRect().height).toBe(48);
  },
});

/** An empty Page on a phone. */
export const EmptyOnAPhone = OnAnEmptyPage.extend({ globals: phone });

type UndoAsked = Parameters<typeof client.session.undoTurn>[0];

/**
 * The Page as a spec that Claude just split into six Tasks, in the chat beside it. The
 * Undo of that turn is answered as the server answers it: all it made goes into the Trash.
 */
function splitUp({ session }: { session: Session }, made: readonly Page[]) {
  const story = asking(page, text);
  return {
    ...story,
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      const undo = story.beforeEach({ loaded });
      const queryClient = loaded.queryClient as QueryClient;
      const without = queryClient.getQueryData<Page[]>(pagesQuery.queryKey)!;
      const withThem = [...without, tasksPage, ...sixTasks];
      queryClient.setQueryData<Page[]>(pagesQuery.queryKey, withThem);
      queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, (all) => [...all!, session]);
      queryClient.setMutationDefaults(orpc.session.undoTurn.mutationKey(), {
        mutationFn: async ({ turn, again }: UndoAsked) => {
          const pages = made.map(({ id, title }): UndonePage => ({
            id,
            title,
            undone: !again,
            left: [],
          }));
          const gone = new Set(made.map(({ id }) => id));
          queryClient.setQueryData<Page[]>(
            pagesQuery.queryKey,
            again ? withThem : withThem.filter(({ id }) => !gone.has(id)),
          );
          // A Database takes its rows along.
          const entries = made[0]!.database ? [made] : made.map((each) => [each]);
          queryClient.setQueryData<TrashEntry[]>(
            trashQuery.queryKey,
            (again ? [] : entries).map((along) => ({
              kind: "page",
              id: along[0]!.id,
              at: 0,
              by: { kind: "person" },
              pages: [...along],
            })),
          );
          tell(session, { type: "turn-undone", turn, pages });
          return { pages };
        },
      });
      rememberChat({ projectId: "loom" }, session.id);
      return undo;
    },
  };
}

/** The chat beside the Page, with the summary of its turn. */
async function summaryBeside(canvas: Canvas, userEvent: { click: (on: Element) => Promise<void> }) {
  await textOf(canvas);
  await userEvent.click(await inTopBar(canvas));
  return within(await chatBeside(canvas)).findByRole("group", { name: "Changed in this turn" });
}
const linesOf = (summary: HTMLElement) =>
  within(within(summary).getByRole("list", { name: "Changed Pages" }))
    .getAllByRole("button", { expanded: false })
    .map((row) => row.innerText.replaceAll(/\s+/g, " ").trim());

/** Split into Tasks: six rows of the Project's Database are one line, and the Page says what links to it. */
export const SplitIntoTasks = meta.story({
  ...splitUp(chatsSplittingAPage.intoTheDatabase, sixTasks),
  play: async ({ canvas, userEvent }) => {
    const summary = await summaryBeside(canvas, userEvent);
    await expect(summary).toHaveTextContent(/^6 changed rows/);
    await expect(linesOf(summary)).toEqual(["📋 Tasks 6 rows"]);
    await expect(within(summary).getByRole("button", { name: "Undo Page changes" })).toBeVisible();
    await expect(canvas.getByText("Linked from 6 Pages")).toBeVisible();
  },
});

/** One Undo takes all six back, and Redo brings them again. */
export const SplitIntoTasksUndone = meta.story({
  ...splitUp(chatsSplittingAPage.intoTheDatabase, sixTasks),
  play: async ({ canvas, userEvent }) => {
    const summary = await summaryBeside(canvas, userEvent);
    const button = within(summary).getByRole("button", { name: "Undo Page changes" });
    const linked = () => canvas.queryByText("Linked from 6 Pages");
    await userEvent.click(button);
    await waitFor(() => expect(button).toHaveAccessibleName("Redo Page changes"));
    await expect(linesOf(summary)).toEqual(["📋 Tasks 6 rows In the Trash"]);
    await waitFor(() => expect(linked()).toBeNull());
    await userEvent.click(button);
    await waitFor(() => expect(button).toHaveAccessibleName("Undo Page changes"));
    await waitFor(() => expect(linked()).toBeVisible());
    await userEvent.click(button);
    await waitFor(() => expect(button).toHaveAccessibleName("Redo Page changes"));
  },
});

/** The line folds open to the six, and one of them to what it says, with its link to the Page. */
export const OneOfTheTasks = meta.story({
  ...splitUp(chatsSplittingAPage.intoTheDatabase, sixTasks),
  play: async ({ canvas, userEvent }) => {
    const summary = within(await summaryBeside(canvas, userEvent));
    await userEvent.click(summary.getByRole("button", { name: /Tasks/ }));
    const rows = within(summary.getByRole("list", { name: "Rows of Tasks" }));
    await expect(rows.getAllByRole("listitem")).toHaveLength(6);
    await userEvent.click(rows.getByRole("button", { name: /^Dig over the long bed/ }));
    await expect(rows.getByText(/^Status:/)).toHaveTextContent("Status: To do");
    const says = rows.getByRole("region", { name: "What Dig over the long bed said" });
    await expect(says).toHaveTextContent("Once the peas are out, before the beans go in.");
    await expect(within(says).getByRole("link", { name: /Beds for next year/ })).toBeVisible();
  },
});

/** The Project had no Database for Tasks: the one Claude made is the same line, and goes with the same Undo. */
export const SplitIntoANewDatabase = meta.story({
  ...splitUp(chatsSplittingAPage.intoANewDatabase, [tasksPage, ...sixTasks]),
  play: async ({ canvas, userEvent }) => {
    const summary = await summaryBeside(canvas, userEvent);
    await expect(summary).toHaveTextContent(/^1 changed Page6 changed rows/);
    await expect(linesOf(summary)).toEqual(["📋 Tasks 6 rows New"]);
    await userEvent.click(within(summary).getByRole("button", { name: /Tasks/ }));
    await expect(within(summary).getByText(/^From the Template/)).toHaveTextContent("“Tasks”");
    await expect(within(summary).getByText(/^Properties:/)).toHaveTextContent("Status, Due");
  },
});

/** On a phone the chat covers the Page, with the same line and its Undo. */
export const SplitIntoTasksOnAPhone = meta.story({
  ...splitUp(chatsSplittingAPage.intoTheDatabase, sixTasks),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const summary = await summaryBeside(canvas, userEvent);
    await expect(linesOf(summary)).toEqual(["📋 Tasks 6 rows"]);
    const undo = within(summary).getByRole("button", { name: "Undo Page changes" });
    await expect(undo).toBeVisible();
    await expect(undo.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
    await expect(summary.scrollWidth).toBeLessThanOrEqual(summary.clientWidth);
  },
});

/** Undone there, with the Database that Claude made for them. */
export const SplitIntoTasksUndoneOnAPhone = meta.story({
  ...splitUp(chatsSplittingAPage.intoANewDatabase, [tasksPage, ...sixTasks]),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const summary = await summaryBeside(canvas, userEvent);
    await userEvent.click(within(summary).getByRole("button", { name: "Undo Page changes" }));
    await waitFor(() => expect(linesOf(summary)).toEqual(["📋 Tasks 6 rows In the Trash"]));
  },
});
