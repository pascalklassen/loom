import type { Session } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, userEvent as user, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import { pasteInto, writtenIn } from "../../.storybook/message-box.ts";
import preview from "../../.storybook/preview.tsx";
import { chats, seedSidebar } from "../../.storybook/sidebar-data.ts";
import { gardenPhoto, sent as attached } from "../attachments/attachment-samples.ts";
import { seedCheckoutFiles } from "../files/file-samples.ts";
import { samplePage } from "../pages/page-samples.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { orpc } from "../rpc/client.ts";
import {
  olderChat,
  sampleWorkspace,
  seedSampleWorkspace,
} from "../workspaces/workspace-samples.ts";
import { allProjectsChats, tell } from "./chat-samples.ts";
import { newChatComposerKey, useComposerStore } from "./composer-store.ts";
import { sessionsQuery } from "./sessions-query.ts";

// "@" in a message box: the Pages and files it offers, a Page mentioned in the
// sentence, and the message as it was sent.

const id = (last: number) => `9e000000-0000-4000-8000-00000000000${last}`;
const beds = samplePage(id(1), "Beds for next year", 50, { icon: "🌱" });
const sources = samplePage(id(2), "Sources", 30);
const app = samplePage(id(3), "App on a phone", 400, { icon: "📱" });
const glossary = samplePage(id(4), "Glossary", 5, { projectId: "docs", icon: "📖" });
const guide = samplePage(id(5), "Guide to the app", 9, { projectId: "docs" });

const idle = chats.find(({ title }) => title === "Explain the live stream")!;
const across = allProjectsChats.west.session;
const sent = fn(async (_input: unknown) => {});

const resetComposers = () => useComposerStore.setState(useComposerStore.getInitialState());

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  beforeEach: [
    seeded((queryClient: QueryClient) => {
      const undo = seedSidebar(queryClient);
      queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, (all = []) => [...all, across]);
      queryClient.setQueryData(pagesQuery.queryKey, [beds, sources, app, glossary, guide]);
      const answer =
        (session: Session) =>
        async (input: unknown): Promise<Session> => {
          await sent(input);
          return session;
        };
      queryClient.setMutationDefaults(orpc.session.send.mutationKey(), { mutationFn: sent });
      queryClient.setMutationDefaults(orpc.session.create.mutationKey(), {
        mutationFn: answer(idle),
      });
      return undo;
    }),
    () => {
      sent.mockClear();
      resetComposers();
      return resetComposers;
    },
  ],
});

const phone = { viewport: { value: "phone" } };
const inAChat = appAt(`/projects/loom/chats/${idle.id}`);

type Canvas = ReturnType<typeof within>;
type UserEvent = Pick<typeof user, "click">;
const field = (canvas: Canvas) => canvas.findByRole("textbox", { name: "Message" });
const list = (canvas: Canvas) =>
  canvas.findByRole("listbox", { name: "Mention a Page or attach a file" });
const offered = async (canvas: Canvas) =>
  within(await list(canvas))
    .getAllByRole("option")
    .map((option: HTMLElement) => option.textContent);
const offers = (canvas: Canvas, ...names: string[]) =>
  waitFor(async () => expect(await offered(canvas)).toEqual(names));
/** Where only Pages are listed. */
const offersPages = (canvas: Canvas, ...names: string[]) =>
  waitFor(async () => {
    const pages = within(await canvas.findByRole("listbox", { name: "Mention a Page" }));
    await expect(pages.getAllByRole("option").map((each) => each.textContent)).toEqual(names);
  });
/** The newest first, whatever its Project. */
const everyPage = [
  "📖Glossaryloom-docs",
  "Guide to the apploom-docs",
  "Sourcesloom-reimagined",
  "🌱Beds for next yearloom-reimagined",
  "📱App on a phoneloom-reimagined",
];
async function pickAllProjects(main: Canvas, userEvent: UserEvent): Promise<void> {
  await userEvent.click(await main.findByRole("button", { name: /^Project: / }));
  await userEvent.click(
    await within(document.body).findByRole("menuitem", { name: "All Projects" }),
  );
}
const listGoes = (canvas: Canvas) =>
  waitFor(() => expect(canvas.queryByRole("listbox")).toBeNull());
/** Where the message box of this field stands. */
const boxOf = (words: HTMLElement) => words.closest("form")!.getBoundingClientRect();
const quietLine = "Claude can read and change this Page and everything in it";

/** The Pages of this Project, then others' with its name, then at most three files. */
export const PagesAndFiles = meta.story({
  ...inAChat,
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(await field(canvas), "Read @");
    await offers(
      canvas,
      "Sources",
      "🌱Beds for next year",
      "📱App on a phone",
      "📖Glossaryloom-docs",
      "Guide to the apploom-docs",
      "logo.png",
      "README.md",
      ".gitignore",
    );
  },
});

export const Narrowing = PagesAndFiles.extend({
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(await field(canvas), "Read @app");
    await offers(canvas, "📱App on a phone", "Guide to the apploom-docs", "app.tssrc");
    await expect(await field(canvas)).toHaveFocus();
  },
});

/** Neither a Page nor a file: it says so, and what was typed stays words. */
export const NoMatch = meta.story({
  ...inAChat,
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(await field(canvas), "Ask @zebra");
    await expect(await canvas.findByText("No Page or file has this in its name.")).toBeVisible();
  },
});

export const LeavingItAsWords = NoMatch.extend({
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(await field(canvas), "Ask @zebra");
    await canvas.findByText("No Page or file has this in its name.");
    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(canvas.queryByText("No Page or file has this in its name.")).toBeNull(),
    );
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(sent).toHaveBeenCalledOnce());
    await expect(sent.mock.calls[0]![0]).toEqual({
      sessionId: idle.id,
      text: "Ask @zebra",
      images: [],
      attachments: [],
    });
  },
});

/** The same on a phone, where it says so on top of the message box. */
export const NoMatchOnAPhone = NoMatch.extend({
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const words = await field(canvas);
    await userEvent.type(words, "Ask @zebra");
    const said = await canvas.findByText("No Page or file has this in its name.");
    await waitFor(() =>
      expect(said.getBoundingClientRect().bottom).toBeLessThanOrEqual(boxOf(words).top),
    );
  },
});

/** A Page stands in the sentence with its icon and name, and goes as a Mention of it. */
export const InTheSentence = meta.story({
  ...inAChat,
  play: async ({ canvas, userEvent }) => {
    const words = await field(canvas);
    await userEvent.type(words, "Compare @beds");
    await offers(canvas, "🌱Beds for next year");
    await userEvent.keyboard("{Enter}");
    await listGoes(canvas);
    await userEvent.keyboard("with last year");
    await expect(words).toHaveTextContent("Compare 🌱Beds for next year with last year");
    // This Project's Pages are open to its chats anyway.
    await expect(canvas.queryByText(quietLine)).toBeNull();
  },
});

export const Sending = InTheSentence.extend({
  play: async ({ canvas, userEvent }) => {
    const words = await field(canvas);
    await userEvent.type(words, "Compare @beds");
    await offers(canvas, "🌱Beds for next year");
    await userEvent.keyboard("{Enter}with @sour{Tab}{Enter}");
    await waitFor(() => expect(sent).toHaveBeenCalledOnce());
    await expect(sent.mock.calls[0]![0]).toEqual({
      sessionId: idle.id,
      text: "Compare Beds for next year with Sources",
      images: [],
      attachments: [],
      mentions: [
        { pageId: beds.id, at: { from: 8, to: 26 } },
        { pageId: sources.id, at: { from: 32, to: 39 } },
      ],
    });
    await expect(words).toHaveTextContent(/^$/);
  },
});

/**
 * A message that couldn't be sent comes back in front of what was written meanwhile, and
 * the Pages in both are Mentions still: sent again, it names them where they now stand.
 */
export const BackAfterItFailed = meta.story({
  ...inAChat,
  play: async ({ canvas, loaded, userEvent }) => {
    const queryClient = loaded.queryClient as QueryClient;
    const answer = Promise.withResolvers<never>();
    const { mutationFn } = queryClient.getMutationDefaults(orpc.session.send.mutationKey());
    queryClient.setMutationDefaults(orpc.session.send.mutationKey(), {
      mutationFn: () => answer.promise,
    });
    const words = await field(canvas);
    await userEvent.type(words, "Read @glos");
    await offers(canvas, "📖Glossaryloom-docs");
    await userEvent.keyboard("{Enter}{Enter}");
    await waitFor(() => expect(writtenIn(words)).toBe(""));
    await expect(canvas.queryByText(quietLine)).toBeNull();
    await userEvent.keyboard("Then @beds");
    await offers(canvas, "🌱Beds for next year");
    await userEvent.keyboard("{Enter}too");
    queryClient.setMutationDefaults(orpc.session.send.mutationKey(), { mutationFn });
    answer.reject(new Error("The server is gone"));
    await waitFor(() =>
      expect(writtenIn(words)).toBe("Read 📖Glossary \n\nThen 🌱Beds for next year too"),
    );
    await expect(words.querySelectorAll("[data-mention]")).toHaveLength(2);
    await expect(await canvas.findByText(quietLine)).toBeVisible();
    await waitFor(() => expect(canvas.getByRole("button", { name: "Send" })).toBeEnabled());
  },
});

export const SendingItAgain = BackAfterItFailed.extend({
  play: async (context) => {
    await BackAfterItFailed.input.play!(context as never);
    await context.userEvent.keyboard("{Enter}");
    await waitFor(() => expect(sent).toHaveBeenCalledOnce());
    await expect(sent.mock.calls[0]![0]).toMatchObject({
      text: "Read Glossary \n\nThen Beds for next year too",
      mentions: [
        { pageId: glossary.id, at: { from: 5, to: 13 } },
        { pageId: beds.id, at: { from: 21, to: 39 } },
      ],
    });
  },
});

/** A Backspace takes the whole Page out of the sentence, and with it the Mention. */
export const TakenOut = meta.story({
  ...inAChat,
  play: async ({ canvas, userEvent }) => {
    const words = await field(canvas);
    await userEvent.type(words, "Read @glos");
    await offers(canvas, "📖Glossaryloom-docs");
    await userEvent.keyboard("{Enter}");
    await expect(await canvas.findByText(quietLine)).toBeVisible();
    await userEvent.keyboard("{Backspace}{Backspace}");
    await waitFor(() => expect(canvas.queryByText(quietLine)).toBeNull());
    await userEvent.keyboard("it{Enter}");
    await waitFor(() => expect(sent).toHaveBeenCalledOnce());
    await expect(sent.mock.calls[0]![0]).not.toHaveProperty("mentions");
  },
});

/** A file does what adding a file does: it is attached, and leaves the sentence. */
export const AFile = meta.story({
  ...inAChat,
  play: async ({ canvas, userEvent }) => {
    const words = await field(canvas);
    await userEvent.type(words, "Explain @count");
    await offers(canvas, "count-lines.tssrc");
    await userEvent.click(within(await list(canvas)).getByRole("option"));
    await expect(await canvas.findByRole("list", { name: "Context" })).toHaveTextContent(
      "count-lines.ts",
    );
    await expect(words).toHaveTextContent(/^Explain$/);
    await expect(words).toHaveFocus();
  },
});

export const SendingAFile = AFile.extend({
  play: async ({ canvas, userEvent }) => {
    await AFile.input.play!({ canvas, userEvent } as never);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(sent).toHaveBeenCalledOnce());
    await expect(sent.mock.calls[0]![0]).toEqual({
      sessionId: idle.id,
      text: "@src/count-lines.ts\n\nExplain",
      images: [],
      attachments: [],
    });
  },
});

/** The Page of another Project opens to this chat, which a quiet line says. */
export const OfAnotherProject = meta.story({
  ...inAChat,
  play: async ({ canvas, userEvent }) => {
    const words = await field(canvas);
    await userEvent.type(words, "Use the words of @glos");
    await offers(canvas, "📖Glossaryloom-docs");
    await userEvent.keyboard("{Enter}");
    await expect(words).toHaveTextContent("Use the words of 📖Glossary");
    await expect(await canvas.findByText(quietLine)).toBeVisible();
  },
});

/** What is pasted is words, though it looks like a Mention where it came from. */
export const PastedLookAlike = meta.story({
  ...inAChat,
  play: async ({ canvas, userEvent }) => {
    const words = await field(canvas);
    await userEvent.click(words);
    const data = new DataTransfer();
    data.setData("text/plain", `Glossary /pages/${glossary.id}`);
    data.setData("text/html", `<span data-type="mention" data-id="${glossary.id}">Glossary</span>`);
    await userEvent.paste(data);
    await expect(words).toHaveTextContent(`Glossary /pages/${glossary.id}`);
    await expect(canvas.queryByText(quietLine)).toBeNull();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(sent).toHaveBeenCalledOnce());
    await expect(sent.mock.calls[0]![0]).not.toHaveProperty("mentions");
  },
});

/** A sent message with two: in its sentence, and as Ask Claude sends it, with words of the Page. */
export const Sent = meta.story({
  ...inAChat,
  play: async ({ canvas }) => {
    const transcript = await canvas.findByRole("log", { name: "Transcript" });
    tell(idle, {
      type: "user-message",
      text: "Compare Beds for next year with this.",
      mentions: [
        { pageId: beds.id, title: beds.title, at: { from: 8, to: 26 } },
        { pageId: glossary.id, title: glossary.title },
      ],
      passages: [
        { pageId: glossary.id, title: glossary.title, words: "A bed is where one kind grows." },
      ],
    });
    const mentioned = await within(transcript).findByRole("link", { name: /Beds for next year/ });
    await expect(mentioned).toHaveAttribute("href", `/pages/${beds.id}`);
    await expect(within(transcript).getByRole("link", { name: /Glossary/ })).toBeVisible();
    await expect(within(transcript).getByText("“A bed is where one kind grows.”")).toBeVisible();
  },
});

/** On a phone. */
export const SentOnAPhone = Sent.extend({ globals: phone });

/** Writes a message with all it can bring: a Page in its words, words of one, a picture and a file. */
async function writeWithEverything(
  canvas: Canvas,
  userEvent: {
    type: (on: Element, words: string) => Promise<void>;
    keyboard: (keys: string) => Promise<unknown>;
  },
  key: string,
) {
  useComposerStore
    .getState()
    .offer(key, [
      { kind: "words", pageId: beds.id, words: "Beans along the fence, peas behind them." },
    ]);
  const words = await field(canvas);
  await userEvent.type(words, "Compare @beds");
  await offers(canvas, "🌱Beds for next year");
  await userEvent.keyboard("{Enter}");
  pasteInto(words, [await gardenPhoto("beds.svg"), new File(["kale,12"], "seeds.csv")]);
  const chips = await canvas.findByRole("list", { name: "Context" });
  await waitFor(() => expect(within(chips).getAllByRole("listitem")).toHaveLength(3));
  await userEvent.keyboard("with these");
  await expect(words).toHaveTextContent("Compare 🌱Beds for next year with these");
}
const everything = {
  text: "Compare Beds for next year with these",
  attachments: [
    { id: expect.any(String), name: "beds.svg" },
    { id: expect.any(String), name: "seeds.csv" },
  ],
  mentions: [{ pageId: beds.id, at: { from: 8, to: 26 } }],
  passages: [{ pageId: beds.id, words: "Beans along the fence, peas behind them." }],
};

/** A message takes a Page in its words, words of one, a picture and a file at once. */
export const WithEverything = meta.story({
  ...inAChat,
  play: ({ canvas, userEvent }) => writeWithEverything(canvas, userEvent, idle.id),
});

/** On a phone. */
export const WithEverythingOnAPhone = WithEverything.extend({ globals: phone });

export const SendingEverything = WithEverything.extend({
  play: async ({ canvas, userEvent }) => {
    await writeWithEverything(canvas, userEvent, idle.id);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(sent).toHaveBeenCalledOnce());
    await expect(sent.mock.calls[0]![0]).toMatchObject({ sessionId: idle.id, ...everything });
    await expect(await field(canvas)).toHaveTextContent(/^$/);
    await expect(canvas.queryByRole("list", { name: "Context" })).toBeNull();
  },
});

/** The same as a Chat's first message. */
export const StartingWithEverything = meta.story({
  ...appAt("/projects/loom/chats/new"),
  play: async ({ canvas, userEvent }) => {
    await writeWithEverything(canvas, userEvent, newChatComposerKey("loom"));
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(sent).toHaveBeenCalledOnce());
    await expect(sent.mock.calls[0]![0]).toMatchObject({ projectId: "loom", ...everything });
  },
});

/** Sent: the picture and the file stand over the words, what went along of Pages under them. */
export const SentWithEverything = meta.story({
  ...inAChat,
  play: async ({ canvas }) => {
    const transcript = await canvas.findByRole("log", { name: "Transcript" });
    tell(idle, {
      type: "user-message",
      text: "Compare Beds for next year with these.",
      attachments: [
        attached(51, "beds.jpg", { width: 1600, height: 1200 }),
        attached(52, "seeds.csv", { size: 4_100 }),
      ],
      mentions: [{ pageId: beds.id, title: beds.title, at: { from: 8, to: 26 } }],
      passages: [
        { pageId: beds.id, title: beds.title, words: "Beans along the fence, peas behind them." },
      ],
    });
    const all = within(transcript);
    await expect(await all.findByRole("link", { name: /Beds for next year/ })).toBeVisible();
    await expect(all.getByRole("link", { name: /^seeds\.csv/ })).toBeVisible();
    await expect(all.getByText("“Beans along the fence, peas behind them.”")).toBeVisible();
    const shown = all.getByRole<HTMLImageElement>("img", { name: "beds.jpg" });
    await waitFor(() => expect(shown.naturalWidth).toBeGreaterThan(0));
  },
});

/** On a phone. */
export const SentWithEverythingOnAPhone = SentWithEverything.extend({ globals: phone });

/** On Home the picked Project's Pages come first, and its files are offered. */
export const OnHome = meta.story({
  ...appAt("/"),
  play: async ({ canvas, userEvent }) => {
    const main = within(await canvas.findByRole("main"));
    await userEvent.click(await main.findByRole("button", { name: /^Project: / }));
    await userEvent.click(
      await within(document.body).findByRole("menuitem", { name: "loom-docs" }),
    );
    await userEvent.type(await field(main), "Read @app");
    await offers(main, "Guide to the app", "📱App on a phoneloom-reimagined", "app.tssrc");
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await expect(await main.findByText(quietLine)).toBeVisible();
  },
});

export const SendingOnHome = OnHome.extend({
  play: async ({ canvas, userEvent }) => {
    await OnHome.input.play!({ canvas, userEvent } as never);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(sent).toHaveBeenCalledOnce());
    await expect(sent.mock.calls[0]![0]).toMatchObject({
      projectId: "docs",
      text: "Read App on a phone",
      mentions: [{ pageId: app.id, at: { from: 5, to: 19 } }],
    });
  },
});

/**
 * As soon as All Projects is picked, "@" lists Pages alone, the newest first, each with its
 * Project. What was mentioned before stays, and no line says that it opens to the chat:
 * every Page does.
 */
export const OnHomeAcrossAllProjects = meta.story({
  ...appAt("/"),
  play: async ({ canvas, userEvent }) => {
    const main = within(await canvas.findByRole("main"));
    const words = await field(main);
    await userEvent.type(words, "Compare @glos");
    await offers(main, "📖Glossaryloom-docs");
    await userEvent.keyboard("{Enter}");
    await expect(await main.findByText(quietLine)).toBeVisible();
    await pickAllProjects(main, userEvent);
    await waitFor(() => expect(main.queryByText(quietLine)).toBeNull());
    await userEvent.click(words);
    await userEvent.keyboard("with @");
    await offersPages(main, ...everyPage);
  },
});

export const SendingAcrossAllProjects = OnHomeAcrossAllProjects.extend({
  play: async (context) => {
    await OnHomeAcrossAllProjects.input.play!(context as never);
    await context.userEvent.keyboard("sour{Enter}{Enter}");
    await waitFor(() => expect(sent).toHaveBeenCalledOnce());
    await expect(sent.mock.calls[0]![0]).toMatchObject({
      projectId: null,
      text: "Compare Glossary with Sources",
      mentions: [
        { pageId: glossary.id, at: { from: 8, to: 16 } },
        { pageId: sources.id, at: { from: 22, to: 29 } },
      ],
    });
  },
});

/** The same in a chat across all Projects. */
export const AcrossAllProjects = meta.story({
  ...appAt(`/chats/${across.id}`),
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(await field(canvas), "Read @");
    await offersPages(canvas, ...everyPage);
  },
});

export const MentionedAcrossAllProjects = AcrossAllProjects.extend({
  play: async ({ canvas, userEvent }) => {
    const words = await field(canvas);
    await userEvent.type(words, "Use the words of @glos");
    await offersPages(canvas, "📖Glossaryloom-docs");
    await userEvent.keyboard("{Enter}");
    await expect(words).toHaveTextContent("Use the words of 📖Glossary");
    await expect(canvas.queryByText(quietLine)).toBeNull();
  },
});

/** No file is looked for, so none is missed. */
export const NoMatchAcrossAllProjects = AcrossAllProjects.extend({
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(await field(canvas), "Read @logo");
    await expect(await canvas.findByText("No Page has this in its name.")).toBeVisible();
  },
});

export const AcrossAllProjectsOnAPhone = AcrossAllProjects.extend({ globals: phone });

/** The next message, begun on Home while the chat starts, goes on in that chat with its Mention and the caret. */
export const GoingOnInTheChat = meta.story({
  ...appAt("/"),
  play: async ({ canvas, loaded, userEvent }) => {
    const answer = Promise.withResolvers<Session>();
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.session.create.mutationKey(), {
      mutationFn: () => answer.promise,
    });
    const main = within(await canvas.findByRole("main"));
    await userEvent.type(await field(main), "Look at this{Enter}");
    await userEvent.keyboard("Use @glos");
    await offers(main, "📖Glossaryloom-docs");
    await userEvent.keyboard("{Enter}words{ArrowLeft>5/}");
    answer.resolve(idle);
    await main.findByRole("heading", { name: idle.title, level: 1 });
    await waitFor(async () => expect(await field(main)).toHaveFocus());
    await userEvent.keyboard("for ");
    const words = await field(main);
    await expect(writtenIn(words)).toBe("Use 📖Glossary for words");
    await expect(words.querySelectorAll("[data-mention]")).toHaveLength(1);
    await expect(await main.findByText(quietLine)).toBeVisible();
  },
});

export const SendingItInTheChat = GoingOnInTheChat.extend({
  play: async (context) => {
    await GoingOnInTheChat.input.play!(context as never);
    await context.userEvent.keyboard("{Enter}");
    await waitFor(() => expect(sent).toHaveBeenCalledOnce());
    await expect(sent.mock.calls[0]![0]).toMatchObject({
      sessionId: idle.id,
      text: "Use Glossary for words",
      mentions: [{ pageId: glossary.id, at: { from: 4, to: 12 } }],
    });
  },
});

/** In a Workspace's chat the files are its Worktree's. */
export const InAWorkspace = meta.story({
  ...appAt(`/projects/loom/workspaces/${sampleWorkspace.id}/chats/${olderChat.id}`),
  beforeEach: seeded((queryClient) => {
    const undo = seedSampleWorkspace(queryClient, { sessionId: olderChat.id });
    seedCheckoutFiles(queryClient, { workspaceId: sampleWorkspace.id });
    return undo;
  }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(await field(canvas), "Read @app");
    await offers(canvas, "📱App on a phone", "Guide to the apploom-docs", "app.tssrc");
  },
});

/** On a phone the list stands on the message box, over the keyboard, as wide as the box. */
export const OnAPhone = meta.story({
  ...inAChat,
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(await field(canvas), "Read @");
    const options = await list(canvas);
    const box = boxOf(await field(canvas));
    await waitFor(() =>
      expect(options.getBoundingClientRect().bottom).toBeLessThanOrEqual(box.top),
    );
    await expect(options.getBoundingClientRect().width).toBeGreaterThan(box.width - 16);
  },
});

/** A Page of another Project in the sentence, on a phone. */
export const MentionedOnAPhone = OfAnotherProject.extend({
  globals: phone,
});

/** On Home nothing much is over the message box: the list stands under it, and is in sight. */
export const OnHomeOnAPhone = meta.story({
  ...appAt("/"),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const main = within(await canvas.findByRole("main"));
    const words = await field(main);
    await userEvent.type(words, "Read @");
    const options = await list(main);
    await waitFor(() =>
      expect(options.getBoundingClientRect().top).toBeGreaterThanOrEqual(boxOf(words).bottom),
    );
    await expect(options.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
  },
});

/** Where a line ends before a Page's name, its icon goes on to the next line with the name. */
export const TheIconStaysWithTheName = meta.story({
  ...inAChat,
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const words = await field(canvas);
    await userEvent.type(words, "Read @beds");
    await offers(canvas, "🌱Beds for next year");
    await userEvent.keyboard("{Enter}");
    document.getSelection()!.collapse(words.querySelector("p")!, 0);
    const mention = words.querySelector("[data-mention]")!;
    const icon = mention.querySelector("[aria-hidden]")!;
    const name = within(mention as HTMLElement).getByText(beds.title);
    const first = document.createRange();
    const lines = new Set<number>();
    for (const letter of "Before the first frost, please ") {
      await userEvent.keyboard(letter);
      first.setStart(name.firstChild!, 0);
      first.setEnd(name.firstChild!, 1);
      const [sign, start] = [icon.getBoundingClientRect(), first.getBoundingClientRect()];
      lines.add(Math.round(start.top));
      await expect(Math.abs(sign.bottom - start.bottom)).toBeLessThan(6);
      await expect(sign.right).toBeLessThanOrEqual(start.left);
    }
    await expect(lines.size).toBeGreaterThan(1);
  },
});

/** Each of these is a step of its own to take back: a paste, a Page from the list, and a new line. */
export const TakenBackStepByStep = meta.story({
  ...inAChat,
  play: async ({ canvas, userEvent }) => {
    const words = await field(canvas);
    const undo = () => userEvent.keyboard("{Control>}z{/Control}");
    await userEvent.type(words, "Compare ");
    const data = new DataTransfer();
    data.setData("text/plain", "these: ");
    await userEvent.paste(data);
    await userEvent.keyboard("the @beds");
    await offers(canvas, "🌱Beds for next year");
    await userEvent.keyboard("{Enter}{Shift>}{Enter}{/Shift}");
    await expect(words.querySelectorAll("p")).toHaveLength(2);
    await undo();
    await expect(words.querySelectorAll("p")).toHaveLength(1);
    await expect(words).toHaveTextContent("Compare these: the 🌱Beds for next year");
    await undo();
    await expect(words).toHaveTextContent("Compare these: the @beds");
    await undo();
    await expect(words).toHaveTextContent(/^Compare these:$/);
    await undo();
    await expect(words).toHaveTextContent(/^Compare$/);
  },
});
