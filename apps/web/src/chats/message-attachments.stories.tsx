import type { Session } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, screen, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import { nothingOnItsWay } from "../../.storybook/nothing-on-its-way.ts";
import { pasteInto } from "../../.storybook/message-box.ts";
import preview from "../../.storybook/preview.tsx";
import { seedSidebar } from "../../.storybook/sidebar-data.ts";
import {
  halfSent,
  phonePhoto,
  sampleId,
  type SampleAttachmentServer,
} from "../attachments/attachment-samples.ts";
import { keepFile, keptFiles } from "../attachments/kept-files.ts";
import { useSending } from "../attachments/sending.ts";
import { orpc } from "../rpc/client.ts";
import { useConnection } from "../rpc/connection.ts";
import { chatsWithFiles, sampleSessions } from "./chat-samples.ts";
import { useComposerStore } from "./composer-store.ts";
import { keepWaitingMessages } from "./kept-messages.ts";
import { sessionsQuery } from "./sessions-query.ts";
import {
  olderChat,
  sampleWorkspace,
  seedSampleWorkspace,
  workingChat,
} from "../workspaces/workspace-samples.ts";

// The pictures and files of a message: how they stand in the chat, and how they get
// into a message that is being written.

type Said = { sessionId: string; text: string; attachments?: { id: string; name: string }[] };
const said = fn(async (_message: Said) => ({}));
const idle = sampleSessions[1]!;

function resetComposers() {
  useComposerStore.setState(useComposerStore.getInitialState());
}

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  beforeEach: [
    seeded((queryClient: QueryClient) => {
      const undo = seedSidebar(queryClient);
      queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, (all = []) => [
        ...all.filter(({ id }) => id !== idle.id),
        idle,
        ...Object.values(chatsWithFiles).map(({ session }) => session),
      ]);
      queryClient.setMutationDefaults(orpc.session.send.mutationKey(), { mutationFn: said });
      return undo;
    }),
    () => {
      said.mockClear();
      resetComposers();
      return resetComposers;
    },
  ],
});

const at = ({ session }: { session: Session }) => appAt(`/projects/loom/chats/${session.id}`);
const phone = { viewport: { value: "phone" } };
const serverIn = (loaded: Loaded) => loaded.attachments as SampleAttachmentServer;

const transcriptOf = async (canvas: Canvas) =>
  within(await canvas.findByRole("log", { name: "Transcript" }));

/** So many pictures, each with its bytes. */
async function pictures(canvas: Canvas, count: number): Promise<HTMLImageElement[]> {
  const list = within(await (await transcriptOf(canvas)).findByRole("list", { name: "Pictures" }));
  return waitFor(async () => {
    const found = list.getAllByRole<HTMLImageElement>("img");
    await expect(found.filter((each) => each.complete && each.naturalWidth > 0)).toHaveLength(
      count,
    );
    return found;
  });
}

/** Nothing of a page is wider than the phone. */
async function fitsThePhone(canvasElement: HTMLElement) {
  const page = canvasElement.ownerDocument.documentElement;
  await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
}

// ---------------------------------------------------------------- in the chat

/**
 * A message with a picture and a file, a week later: both are still there. The picture
 * shows large at a click, and the PDF opens.
 */
export const AWeekLater = meta.story({
  ...at(chatsWithFiles.aWeekAgo),
  play: async ({ canvas, userEvent }) => {
    await pictures(canvas, 1);
    const transcript = await transcriptOf(canvas);
    const file = transcript.getByRole("link", { name: /^Survey 2026\.pdf/ });
    await expect(file).toHaveAttribute("href", expect.stringContaining(sampleId(42)));
    await expect(file).toHaveAttribute("target", "_blank");
    // Claude looked at it, and there is no Page to name.
    await expect(transcript.getByText("Looked at").closest("p")).toHaveTextContent(
      /^Looked atgauge at low water\.jpg$/,
    );
    const small = transcript.getByRole("button", { name: "gauge at low water.jpg" });
    await userEvent.click(small);
    const large = await screen.findByRole("dialog", { name: "gauge at low water.jpg" });
    await userEvent.click(within(large).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await expect(small).toHaveFocus();
    // Not on it any more, for the picture.
    small.blur();
  },
});

/** On a phone. */
export const AWeekLaterOnAPhone = meta.story({
  ...at(chatsWithFiles.aWeekAgo),
  globals: phone,
  play: async ({ canvas, canvasElement }) => {
    await pictures(canvas, 1);
    await fitsThePhone(canvasElement);
  },
});

/** Several pictures and a file without a word: the pictures side by side, however long or tall. */
export const SeveralWithoutWords = meta.story({
  ...at(chatsWithFiles.several),
  play: async ({ canvas }) => {
    for (const each of await pictures(canvas, 4)) {
      const { width, height } = each.getBoundingClientRect();
      await expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
    }
    const file = (await transcriptOf(canvas)).getByRole("link", { name: /^seeds\.csv/ });
    await expect(file).toHaveAttribute("download", "seeds.csv");
  },
});

/** On a phone they wrap. */
export const SeveralWithoutWordsOnAPhone = meta.story({
  ...at(chatsWithFiles.several),
  globals: phone,
  play: async ({ canvas, canvasElement }) => {
    await pictures(canvas, 4);
    await fitsThePhone(canvasElement);
  },
});

/** A picture and a file that are gone, and that no backup has: the message says so. */
export const MissingFromAMessage = meta.story({
  ...at(chatsWithFiles.missing),
  beforeEach: ({ loaded }) => {
    for (const number of [48, 49]) serverIn(loaded).stands.set(sampleId(number), "missing");
  },
  play: async ({ canvas }) => {
    const transcript = await transcriptOf(canvas);
    for (const name of ["bean.jpg", "seeds.csv"]) {
      await expect(
        await transcript.findByText(`${name} is missing. No backup has it.`),
      ).toBeVisible();
    }
  },
});

/** A message from before Loom kept what went with it says what that was called. */
export const FromBeforeLoomKeptThem = meta.story({
  ...at(chatsWithFiles.namedOnly),
  play: async ({ canvas }) => {
    const transcript = await transcriptOf(canvas);
    await expect(await transcript.findByText("Images: north.jpg, south.jpg")).toBeVisible();
    await expect(transcript.getByText("File: seeds.csv")).toBeVisible();
  },
});

// ---------------------------------------------------------------- while it is written

type Clicks = { click: (on: Element) => Promise<void> };
const goHome = async (canvas: Canvas, userEvent: Clicks) => {
  const sidebar = within(canvas.getByRole("navigation", { name: "Sidebar" }));
  await userEvent.click(sidebar.getByRole("link", { name: "Home" }));
  await expect(await canvas.findByRole("form", { name: "Start a Chat" })).toBeVisible();
};
const openFromHome = async (canvas: Canvas, userEvent: Clicks, name: string) => {
  await goHome(canvas, userEvent);
  await userEvent.click(canvas.getByRole("button", { name: /^Show \d+ more$/ }));
  const latest = canvas.getByRole("list", { name: "Latest chats" });
  await userEvent.click(within(latest).getByRole("link", { name }));
  await expect(await canvas.findByRole("heading", { name, level: 1 })).toBeVisible();
};
const formIn = (canvas: Canvas) => canvas.findByRole("form", { name: "Send a message" });
const chipsOn = (form: HTMLElement) =>
  within(within(form).getByRole("list", { name: "Context" }))
    .getAllByRole("listitem")
    .map((chip) => chip.textContent);

/**
 * A pasted photo and a file, sent before they have arrived: the message waits for them,
 * says so, and goes by itself. A photo is made smaller first, as in a Page.
 */
export const SentOnceTheyAreThere = meta.story({
  ...at({ session: idle }),
  play: async ({ canvas, loaded, userEvent }) => {
    const server = serverIn(loaded);
    server.isGone = true;
    const form = await formIn(canvas);
    const message = within(form).getByRole("textbox", { name: "Message" });
    pasteInto(message, [await phonePhoto("beds.jpg"), new File(["kale,12"], "seeds of 73.csv")]);
    await waitFor(() => expect(within(form).getAllByRole("listitem")).toHaveLength(2));
    await userEvent.type(message, "What fits here?{Enter}");
    await expect(await within(form).findByText(/^Sends once Loom has/)).toHaveTextContent(
      "Sends once Loom has beds.jpg, seeds of 73.csv.",
    );
    await expect(within(form).getByRole("button", { name: "Send" })).toBeDisabled();
    await waitFor(() =>
      expect(chipsOn(form)).toEqual(["beds.jpgNot sent yet", "seeds of 73.csvNot sent yet"]),
    );
    await expect(said).not.toHaveBeenCalled();

    server.isGone = false;
    useConnection.setState({ open: false });
    useConnection.setState({ open: true });
    await waitFor(() => expect(said).toHaveBeenCalledOnce());
    const [{ text, attachments = [] }] = said.mock.calls[0]!;
    await expect(text).toBe("What fits here?");
    await expect(attachments.map(({ name }) => name)).toEqual(["beds.jpg", "seeds of 73.csv"]);
    await expect(attachments.every(({ id }) => server.arrived.has(id))).toBe(true);
    await expect(within(form).queryByRole("list", { name: "Context" })).toBeNull();
  },
});

/** Sends the message below, which waits for a file then. */
async function sendsOnceThere(
  canvas: Canvas,
  userEvent: { click: (on: Element) => Promise<void> },
) {
  const form = await formIn(canvas);
  await userEvent.click(within(form).getByRole("button", { name: "Send" }));
  await expect(await within(form).findByText("Sends once Loom has Survey 2026.pdf.")).toBeVisible();
  // A small file is there before a spinner would only flicker.
  const button = within(form).getByRole("button", { name: "Send" });
  await expect(button).toBeDisabled();
  await expect(button.querySelector(".animate-spin")).toBeNull();
  await waitFor(() => expect(button.querySelector(".animate-spin")).not.toBeNull());
  await waitFor(() => expect(chipsOn(form)).toEqual(["wall.jpg", "Survey 2026.pdf42\u00a0%"]), {
    timeout: 3000,
  });
  await expect(said).not.toHaveBeenCalled();
}

/** The message waits for a file that is still on its way: how it looks. */
export const WaitingForAFile = meta.story({
  ...at({ session: idle }),
  beforeEach: () => {
    useComposerStore.setState({
      words: { [idle.id]: "What does the survey say about the wall?" },
      chips: {
        [idle.id]: [
          { kind: "attachment", id: sampleId(71), name: "wall.jpg", size: 9, width: 4, height: 3 },
          { kind: "attachment", id: sampleId(72), name: "Survey 2026.pdf", size: 1000 },
        ],
      },
    });
    const file = new Blob(["x".repeat(1000)]);
    useSending.setState({
      files: {
        [sampleId(72)]: { url: "about:blank", file, sent: 420, waits: false, trouble: null },
      },
    });
  },
  play: async ({ canvas, userEvent }) => sendsOnceThere(canvas, userEvent),
});

/** On a phone. */
export const WaitingForAFileOnAPhone = WaitingForAFile.extend({
  globals: phone,
  play: async ({ canvas, canvasElement, userEvent }) => {
    await sendsOnceThere(canvas, userEvent);
    await fitsThePhone(canvasElement);
  },
});

/** Whoever writes on isn't sent yet; a file that is taken off is waited for no longer. */
export const ChangedWhileItWaits = WaitingForAFile.extend({
  play: async ({ canvas, userEvent }) => {
    const form = await formIn(canvas);
    const message = within(form).getByRole("textbox", { name: "Message" });
    await userEvent.type(message, " And the steps?");
    await expect(within(form).queryByText(/^Sends once/)).toBeNull();
    await userEvent.type(message, "{Enter}");
    await expect(await within(form).findByText(/^Sends once/)).toBeVisible();
    await userEvent.click(within(form).getByRole("button", { name: "Remove Survey 2026.pdf" }));
    await waitFor(() => expect(said).toHaveBeenCalledOnce());
    await expect(said.mock.calls[0]![0]).toMatchObject({
      text: "What does the survey say about the wall? And the steps?",
      attachments: [{ id: sampleId(71), name: "wall.jpg" }],
    });
    await expect(useSending.getState().files).toEqual({});
  },
});

const waitsForTheSurvey = "Sends once Loom has Survey 2026.pdf.";
const surveyArrives = () => useSending.setState({ files: {} });

/** The person goes to another chat before the file is there: the message goes from the first all the same. */
export const GoneElsewhereWhileItWaits = WaitingForAFile.extend({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(within(await formIn(canvas)).getByRole("button", { name: "Send" }));
    await expect(await canvas.findByText(waitsForTheSurvey)).toBeVisible();
    await openFromHome(canvas, userEvent, "Tidy the README");
    await expect(said).not.toHaveBeenCalled();
    surveyArrives();
    await waitFor(() => expect(said).toHaveBeenCalledOnce());
    await expect(said.mock.calls[0]![0]).toMatchObject({
      sessionId: idle.id,
      text: "What does the survey say about the wall?",
      attachments: [{ name: "wall.jpg" }, { name: "Survey 2026.pdf" }],
    });
    // The person stays where they went, and it is gone from the first chat's box.
    await expect(canvas.getByRole("heading", { name: "Tidy the README", level: 1 })).toBeVisible();
    await openFromHome(canvas, userEvent, idle.title);
    const form = await formIn(canvas);
    await expect(within(form).queryByRole("list", { name: "Context" })).toBeNull();
    await expect(within(form).getByRole("textbox", { name: "Message" })).toHaveTextContent("");
  },
});

/** Whoever comes back before the file is there finds the message waiting still. */
export const BackWhileItWaits = WaitingForAFile.extend({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(within(await formIn(canvas)).getByRole("button", { name: "Send" }));
    await goHome(canvas, userEvent);
    await expect(canvas.queryByText(waitsForTheSurvey)).toBeNull();
    await openFromHome(canvas, userEvent, idle.title);
    await expect(await canvas.findByText(waitsForTheSurvey)).toBeVisible();
    await userEvent.type(
      within(await formIn(canvas)).getByRole("textbox", { name: "Message" }),
      " Wait",
    );
    await expect(canvas.queryByText(waitsForTheSurvey)).toBeNull();
    surveyArrives();
    await goHome(canvas, userEvent);
    await expect(said).not.toHaveBeenCalled();
  },
});

const keptNames = async () => (await keptFiles()).map(({ name }) => name);

/** Loom is closed before the file is there: the message waits on this device, and goes once Loom is open again. */
export const SentAfterAReload = meta.story({
  ...at({ session: idle }),
  play: async ({ canvas, loaded, userEvent }) => {
    const server = serverIn(loaded);
    server.isGone = true;
    const stop = keepWaitingMessages(server);
    const message = within(await formIn(canvas)).getByRole("textbox", { name: "Message" });
    pasteInto(message, [new File(["kale,12"], "seeds of 74.csv")]);
    await waitFor(async () => expect(chipsOn(await formIn(canvas))).toHaveLength(1));
    await expect(await keptNames()).toEqual([]);
    await userEvent.type(message, "What fits here?{Enter}");
    await expect(await canvas.findByText("Sends once Loom has seeds of 74.csv.")).toBeVisible();
    await waitFor(async () => expect(await keptNames()).toEqual(["seeds of 74.csv"]));

    // The window goes, and with it all that only it knew. The device has the rest.
    stop();
    const files = await keptFiles();
    useComposerStore.setState({ words: {}, chips: {}, sendsLater: {} });
    await nothingOnItsWay();
    for (const { pageIds, ...each } of files) await keepFile(each, pageIds[0]!);
    await waitFor(() => expect(canvas.queryByText(/^Sends once/)).toBeNull());

    const stopAgain = keepWaitingMessages(server);
    await expect(await canvas.findByText("Sends once Loom has seeds of 74.csv.")).toBeVisible();
    await expect(message).toHaveTextContent("What fits here?");
    await expect(said).not.toHaveBeenCalled();
    server.isGone = false;
    useConnection.setState({ open: false });
    useConnection.setState({ open: true });
    await waitFor(() => expect(said).toHaveBeenCalledOnce());
    await expect(said.mock.calls[0]![0]).toMatchObject({
      sessionId: idle.id,
      text: "What fits here?",
      attachments: [{ name: "seeds of 74.csv" }],
    });
    await waitFor(async () => expect(await keptNames()).toEqual([]));
    stopAgain();

    // Nothing is left that a next start would send once more.
    const stopLast = keepWaitingMessages(server);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await expect(said).toHaveBeenCalledOnce();
    stopLast();
  },
});

/** Another chat works in the Worktree as the file arrives: the message goes once that is done. */
export const HeldUpAsTheFileArrives = meta.story({
  ...appAt(`/projects/loom/workspaces/${sampleWorkspace.id}`),
  beforeEach: ({ loaded }) => {
    const queryClient = loaded.queryClient as QueryClient;
    const undo = seedSampleWorkspace(queryClient, { sessionId: olderChat.id });
    queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, [olderChat]);
    useComposerStore.setState({
      words: { [olderChat.id]: "Does the new name fit?" },
      chips: {
        [olderChat.id]: [
          { kind: "attachment", id: sampleId(72), name: "Survey 2026.pdf", size: 1000 },
        ],
      },
    });
    halfSent(72, 0.42);
    return undo;
  },
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.click(within(await formIn(canvas)).getByRole("button", { name: "Send" }));
    await expect(await canvas.findByText(waitsForTheSurvey)).toBeVisible();
    const works = (state: Session["state"]) =>
      (loaded.queryClient as QueryClient).setQueryData<Session[]>(sessionsQuery.queryKey, [
        olderChat,
        { ...workingChat, state },
      ]);
    works("working");
    await expect(
      await canvas.findByRole("status", { name: "Another chat is working" }),
    ).toBeVisible();
    surveyArrives();
    await expect(await canvas.findByText("Sends as soon as it can.")).toBeVisible();
    await expect(said).not.toHaveBeenCalled();
    works("idle");
    await waitFor(() => expect(said).toHaveBeenCalledOnce());
    await expect(said.mock.calls[0]![0]).toMatchObject({ sessionId: olderChat.id });
    await expect(canvas.queryByText("Sends as soon as it can.")).toBeNull();
  },
});

/** A file Loom can't take holds the message back and says so. "Try again" sends it, and the message goes. */
export const FileNotSent = meta.story({
  ...at({ session: idle }),
  play: async ({ canvas, loaded, userEvent }) => {
    const server = serverIn(loaded);
    server.isFull = true;
    const form = within(await formIn(canvas));
    const message = form.getByRole("textbox", { name: "Message" });
    await userEvent.type(message, "What does the survey say?");
    pasteInto(message, [new File(["the survey"], "Survey 2026.pdf")]);
    const again = await form.findByRole("button", { name: "Try again to send Survey 2026.pdf" });
    await expect(form.getByText("Survey 2026.pdf: Not sent")).toBeVisible();
    await userEvent.click(form.getByRole("button", { name: "Send" }));
    await expect(await form.findByText("Sends once Loom has Survey 2026.pdf.")).toBeVisible();
    await expect(again).toBeVisible();
    await expect(said).not.toHaveBeenCalled();
  },
});

/** On a phone. */
export const FileNotSentOnAPhone = FileNotSent.extend({
  globals: phone,
  play: async (context) => {
    await FileNotSent.input.play!(context as never);
    await fitsThePhone(context.canvasElement);
  },
});

/** Tried again once there is room, it arrives, and the message goes. */
export const FileSentAfterAll = FileNotSent.extend({
  play: async (context) => {
    await FileNotSent.input.play!(context as never);
    const { canvas, loaded, userEvent } = context;
    serverIn(loaded).isFull = false;
    const form = within(await formIn(canvas));
    await userEvent.click(form.getByRole("button", { name: "Try again to send Survey 2026.pdf" }));
    await waitFor(() => expect(said).toHaveBeenCalledOnce());
  },
});

/** A picture is a message by itself. Copied words with a picture of them are pasted as words. */
export const APictureAlone = meta.story({
  ...at({ session: idle }),
  play: async ({ canvas, userEvent }) => {
    const form = await formIn(canvas);
    const message = within(form).getByRole("textbox", { name: "Message" });
    const photo = await phonePhoto("one bed.jpg", 400);
    pasteInto(message, [photo], "Bed, 1.2 m");
    await expect(message).toHaveTextContent("Bed, 1.2 m");
    await expect(within(form).queryByRole("listitem")).toBeNull();
    await userEvent.clear(message);
    await expect(within(form).getByRole("button", { name: "Send" })).toBeDisabled();
    pasteInto(message, [photo]);
    await waitFor(() => expect(chipsOn(form)).toEqual(["one bed.jpg"]));
    await userEvent.click(within(form).getByRole("button", { name: "Send" }));
    await waitFor(() => expect(said).toHaveBeenCalledOnce());
    await expect(said.mock.calls[0]![0]).toMatchObject({
      text: "",
      attachments: [{ name: "one bed.jpg" }],
    });
  },
});
