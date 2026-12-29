import type { Session } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, screen, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { seedSidebar } from "../../.storybook/sidebar-data.ts";
import {
  phonePhoto,
  sampleId,
  type SampleAttachmentServer,
} from "../attachments/attachment-samples.ts";
import { useSending } from "../attachments/sending.ts";
import { orpc } from "../rpc/client.ts";
import { useConnection } from "../rpc/connection.ts";
import { chatsWithFiles, sampleSessions } from "./chat-samples.ts";
import { useComposerStore } from "./composer-store.ts";
import { sessionsQuery } from "./sessions-query.ts";

// The pictures and files of a message: how they stand in the chat, and how they get
// into a message that is being written.

type Said = { text: string; attachments?: { id: string; name: string }[] };
const said = fn(async (_message: Said) => ({}));
const idle = sampleSessions[1]!;

function resetComposers() {
  useComposerStore.setState({ words: {}, chips: {}, adding: {}, waiting: [] });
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

const formIn = (canvas: Canvas) => canvas.findByRole("form", { name: "Send a message" });
const chipsOn = (form: HTMLElement) =>
  within(within(form).getByRole("list", { name: "Context" }))
    .getAllByRole("listitem")
    .map((chip) => chip.textContent);

/** Pastes into the message, as a browser does with these on the clipboard. */
function pasteInto(message: HTMLElement, files: readonly File[], words = "") {
  const clipboardData = new DataTransfer();
  for (const file of files) clipboardData.items.add(file);
  if (words) clipboardData.setData("text/plain", words);
  const event = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
  message.dispatchEvent(event);
  return event;
}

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
  await waitFor(() => expect(chipsOn(form)).toEqual(["wall.jpg", "Survey 2026.pdf42%"]), {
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
      files: { [sampleId(72)]: { url: "about:blank", file, sent: 420, waits: false } },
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

/** A picture is a message by itself. Copied words with a picture of them are pasted as words. */
export const APictureAlone = meta.story({
  ...at({ session: idle }),
  play: async ({ canvas, userEvent }) => {
    const form = await formIn(canvas);
    const message = within(form).getByRole("textbox", { name: "Message" });
    const photo = await phonePhoto("one bed.jpg", 400);
    const words = pasteInto(message, [photo], "Bed, 1.2 m");
    await expect(words.defaultPrevented).toBe(false);
    await expect(within(form).queryByRole("listitem")).toBeNull();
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
