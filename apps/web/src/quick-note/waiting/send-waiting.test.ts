// The quick notes that wait on a device, with a Loom that answers as the real one does:
// `fetch` throws a TypeError when it can't be reached, and oRPC an ORPCError for the rest.

import type { AttachmentArrival, Page, QuickNote, QuickNoteAnswer } from "@loom/contract";
import { createORPCClient, ORPCError } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { AttachmentServer } from "../../attachments/attachment-server.ts";
import type { LoomIs } from "./loom-there.ts";
import type { WaitingNote } from "./kept-notes.ts";
import type { NotesServer } from "./notes-server.ts";

vi.mock("../../kept-on-device.ts", () => import("../../kept-in-memory.ts"));
const draft = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => draft.get(key) ?? null,
  setItem: (key: string, value: string) => void draft.set(key, value),
});
vi.stubGlobal("addEventListener", () => {});
// What it loads takes a document for a whole one, so that comes after it.
await import("../save-quick-note.ts");
const screen = Object.assign(new EventTarget(), { visibilityState: "visible" });
vi.stubGlobal("document", screen);
vi.stubGlobal("window", new EventTarget());
const {
  isRefusal,
  keepWaiting,
  placeNote,
  sendWithoutGone,
  startSendingNotes,
  takeBackNote,
  useWaiting,
} = await import("./send-waiting.ts");
const { keepNote, letGoOfNote, waitingNotes } = await import("./kept-notes.ts");
const { useQuickNote } = await import("../quick-note-store.ts");
const { quickNoteKey, useComposerStore } = await import("../../chats/composer-store.ts");
const { keptFile } = await import("../../attachments/kept-files.ts");
const { sendAttachment, useSending } = await import("../../attachments/sending.ts");

class Loom implements NotesServer {
  is: LoomIs = "awake";
  /** The words of those it wrote, in turn. */
  readonly written: string[] = [];
  answers: (note: QuickNote) => QuickNoteAnswer | Promise<QuickNoteAnswer> | null = () => null;
  isThere = async () => this.is;
  write = async (note: QuickNote): Promise<QuickNoteAnswer> => {
    const answer = await this.answers(note);
    if (answer) return answer;
    this.written.push(note.text);
    return { outcome: "written", page: { id: "today" } as Page, day: "2026-12-29" };
  };
}
class Files implements AttachmentServer {
  readonly here = new Map<string, string>();
  states = async (ids: string[]) =>
    ids.map((id) => ({ id, state: this.here.has(id) ? ("here" as const) : ("missing" as const) }));
  begin = async (id: string, size: number): Promise<AttachmentArrival> => {
    const here = this.here.has(id);
    return { have: here ? size : 0, here };
  };
  send = async (id: string, size: number, _at: number, part: Blob) => {
    this.here.set(id, await part.text());
    return { have: size, here: true };
  };
  fetchPicture = async () => null;
  titleOf = async () => null;
  url = () => "";
}

let loom: Loom;
let files: Files;
let stop = () => {};
let count = 0;
const note = (text: string, more: Partial<QuickNote> = {}): QuickNote => {
  count += 1;
  return { id: `note-${count}`, writtenAt: count, text, files: [], task: null, ...more };
};
const aPhoto = () => ({ id: `photo-${(count += 1)}`, name: "gate.jpg", size: 5 });
const held = () => Object.values(useWaiting.getState().held);
const asksFor: QuickNoteAnswer = { outcome: "asks", asks: "project" };

const inTheBox = () => useComposerStore.getState().words[quickNoteKey] ?? "";
const shows = (visibilityState: string) => {
  screen.visibilityState = visibilityState;
  screen.dispatchEvent(new Event("visibilitychange"));
};
/** An answer to the first note that is sent, for when the test gives it. */
function answersLate(to = ""): { isAsked: () => boolean; give: (answer: QuickNoteAnswer) => void } {
  const { promise, resolve } = Promise.withResolvers<QuickNoteAnswer>();
  let isAsked = false;
  loom.answers = ({ text }) => {
    if (isAsked || !text.startsWith(to)) return null;
    isAsked = true;
    return promise;
  };
  return { isAsked: () => isAsked, give: resolve };
}
const soon = () => new Promise((resolve) => setTimeout(resolve, 50));

beforeEach(() => {
  loom = new Loom();
  files = new Files();
  useWaiting.setState(useWaiting.getInitialState());
  useComposerStore.setState({ words: {}, chips: {} });
  useQuickNote.setState(useQuickNote.getInitialState());
});
afterEach(async () => {
  loom.answers = () => null;
  loom.is = "awake";
  shows("visible");
  await vi.waitUntil(async () => (await waitingNotes()).length === 0, 5_000);
  stop();
});
const starts = () => (stop = startSendingNotes(loom, files));

test("a note whose photo is nowhere any more is held for that, and goes without it once the person says so", async () => {
  const lost = aPhoto();
  await keepWaiting(files, note("The gate", { files: [lost] }), null);
  starts();
  await vi.waitFor(() => expect(held()).toEqual(["files-gone"]));
  expect(loom.written).toEqual([]);
  expect([...useWaiting.getState().goneFiles]).toEqual([lost.id]);
  await sendWithoutGone(useWaiting.getState().notes[0]!);
  await vi.waitFor(() => expect(loom.written).toEqual(["The gate"]));
});

test("a photo stays here until its note was taken, and is sent again when Loom cleaned it up meanwhile", async () => {
  const photo = aPhoto();
  loom.answers = () => asksFor;
  sendAttachment(files, photo.id, new Blob(["photo"]));
  await keepWaiting(files, note("The gate", { files: [photo] }), null);
  starts();
  await vi.waitFor(() => expect(held()).toEqual(["project"]));
  await vi.waitFor(() => expect(useSending.getState().files).toEqual({}));
  expect(files.here.get(photo.id)).toBe("photo");
  expect(await keptFile(photo.id)).toBeDefined();

  files.here.clear();
  loom.answers = () => null;
  screen.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(files.here.get(photo.id)).toBe("photo"));
  await vi.waitFor(async () => expect(await waitingNotes()).toEqual([]));
  expect(loom.written).toEqual(["The gate"]);
  expect(await keptFile(photo.id)).toBeUndefined();
});

test("what was settled elsewhere is seen as the page comes back into sight", async () => {
  loom.answers = () => asksFor;
  await keepWaiting(files, note("The gate"), null);
  starts();
  await vi.waitFor(() => expect(held()).toEqual(["project"]));
  loom.answers = () => null;
  screen.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(loom.written).toEqual(["The gate"]));
  expect(held()).toEqual([]);
});

test("one that Loom fails with holds up none of the others, and is tried again", async () => {
  let failures = 0;
  loom.answers = ({ text }) => {
    if (text !== "First" || failures > 0) return null;
    failures += 1;
    throw new ORPCError("INTERNAL_SERVER_ERROR");
  };
  await keepWaiting(files, note("First"), null);
  await keepWaiting(files, note("Second"), null);
  starts();
  await vi.waitFor(() => expect(loom.written).toEqual(["Second", "First"]), 5_000);
});

const refusal = () => {
  throw new ORPCError("BAD_REQUEST");
};

test("one that is taken back while others are sent isn't sent any more", async () => {
  loom.answers = refusal;
  await keepWaiting(files, note("First"), null);
  const taken = note("Second");
  await keepWaiting(files, taken, null);
  starts();
  await vi.waitFor(() => expect(held()).toEqual(["refused", "refused"]));

  // Coming back into sight they are all sent again, by a Loom that takes them now.
  const first = answersLate("First");
  screen.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(first.isAsked()).toBe(true));
  await takeBackNote(taken.id);
  expect(inTheBox()).toBe("Second");
  first.give({ outcome: "written", page: null, day: null });
  await vi.waitFor(async () => expect(await waitingNotes()).toEqual([]));
  await soon();
  expect(loom.written).toEqual([]);
});

test("one that another window took back meanwhile isn't sent any more", async () => {
  const [first, second] = [note("First"), note("Second")];
  const late = answersLate("First");
  await keepWaiting(files, first, null);
  await keepWaiting(files, second, null);
  starts();
  await vi.waitFor(() => expect(late.isAsked()).toBe(true));
  await letGoOfNote({ note: second, database: null, isWritten: false });
  late.give({ outcome: "written", page: null, day: null });
  await vi.waitFor(async () => expect(await waitingNotes()).toEqual([]));
  expect(loom.written).toEqual([]);
});

test.each([
  ["written", { outcome: "written", page: null, day: null }, ""],
  ["not taken", null, "The gate"],
] as const)(
  "one under way is taken back only once its answer is there: %s",
  async (_, answer, left) => {
    loom.answers = refusal;
    const waits = note("The gate");
    await keepWaiting(files, waits, null);
    starts();
    await vi.waitFor(() => expect(held()).toEqual(["refused"]));
    const late = Promise.withResolvers<QuickNoteAnswer>();
    let isAsked = false;
    loom.answers = () => {
      isAsked = true;
      return late.promise;
    };
    screen.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(isAsked).toBe(true));
    const taking = takeBackNote(waits.id);
    await soon();
    expect(inTheBox()).toBe("");
    if (answer) late.resolve(answer);
    else late.reject(new ORPCError("BAD_REQUEST"));
    await taking;
    expect(inTheBox()).toBe(left);
    expect(await waitingNotes()).toEqual([]);
    // Unchanged it goes as the same note, should Loom have it after all.
    expect(useQuickNote.getState().tried?.id).toBe(left ? waits.id : undefined);
  },
);

test("a Task goes back into the box with where it goes and when it is due", async () => {
  const task = { databaseId: "0e000000-0000-4000-8000-000000000002", due: "2026-12-30" };
  loom.answers = refusal;
  const waits = note("The keys", { task });
  await keepWaiting(files, waits, "Tasks");
  starts();
  await vi.waitFor(() => expect(held()).toEqual(["refused"]));
  await takeBackNote(waits.id);
  expect(useQuickNote.getState()).toMatchObject({ as: "task", ...task });
});

test("a row goes back into the box with its values, or as lines before what stands there", async () => {
  const height = { property: crypto.randomUUID(), name: "Height", words: "12,50" };
  const seen = { property: crypto.randomUUID(), name: "Seen", words: "" };
  const row = { databaseId: "0e000000-0000-4000-8000-000000000003", values: [height, seen] };
  loom.answers = refusal;
  const [first, second] = [note("Fern", { row }), note("Ivy", { row })];
  await keepWaiting(files, first, "Plants");
  await keepWaiting(files, second, "Plants");
  starts();
  await vi.waitFor(() => expect(held()).toEqual(["refused", "refused"]));
  await takeBackNote(first.id);
  expect(useQuickNote.getState()).toMatchObject({
    as: "row",
    rowDatabaseId: row.databaseId,
    values: { [height.property]: height, [seen.property]: seen },
  });
  expect(inTheBox()).toBe("Fern");
  await takeBackNote(second.id);
  expect(inTheBox()).toMatch(/^Ivy\nHeight: 12,50\s+Fern$/);
});

test.each([
  ["in this window", (waiting: WaitingNote) => placeNote(waiting, null)],
  [
    "in another",
    async (waiting: WaitingNote) => {
      await keepNote({ ...waiting, note: { ...waiting.note, task: null } });
      const another = new BroadcastChannel("loom.quick-notes");
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a channel has none
      another.postMessage("changed");
      await soon();
      another.close();
    },
  ],
])(
  "a place that is picked %s while the note is under way isn't asked for again",
  async (_, picks) => {
    const task = { databaseId: "0e000000-0000-4000-8000-000000000002", due: null };
    loom.answers = () => asksFor;
    await keepWaiting(files, note("The keys", { task }), "Tasks");
    starts();
    await vi.waitFor(() => expect(held()).toEqual(["project"]));
    const late = answersLate();
    screen.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(late.isAsked()).toBe(true));
    await picks(useWaiting.getState().notes[0]!);
    late.give({ outcome: "asks", asks: "database" });
    await vi.waitFor(() => expect(loom.written).toEqual(["The keys"]));
    expect(held()).toEqual([]);
  },
);

test("a window that is hidden doesn't start sending, and finishes the one that is under way", async () => {
  shows("hidden");
  await keepWaiting(files, note("First"), null);
  await keepWaiting(files, note("Second"), null);
  starts();
  await soon();
  expect(loom.written).toEqual([]);
  const first = answersLate("First");
  shows("visible");
  await vi.waitFor(() => expect(first.isAsked()).toBe(true));
  shows("hidden");
  first.give({ outcome: "written", page: null, day: null });
  await vi.waitFor(async () => expect(await waitingNotes()).toHaveLength(1));
  await soon();
  expect(loom.written).toEqual([]);
  shows("visible");
  await vi.waitFor(() => expect(loom.written).toEqual(["Second"]));
});

test("the Quick note's page says what another window sent", async () => {
  stop = startSendingNotes(loom, files, { looksAlways: true });
  const another = new BroadcastChannel("loom.quick-notes");
  const sent = { id: "theirs", page: null, day: "2026-12-29", database: null };
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a channel has none
  another.postMessage({ sent });
  await vi.waitFor(() => expect(useWaiting.getState().sent).toEqual([sent]));
  another.close();
});

test("a page that was killed as it kept a note has it once: it waits, and its box is empty", async () => {
  const waits = note("The gate");
  await keepNote({ note: waits, database: null, isWritten: false });
  loom.is = "asleep";
  useComposerStore.getState().setWords(quickNoteKey, "The gate");
  useQuickNote.setState({ tried: waits });
  starts();
  await vi.waitFor(() => expect(inTheBox()).toBe(""));
  expect(await waitingNotes()).toHaveLength(1);
});

const answering = (body: string, init: ResponseInit) => async () => new Response(body, init);
const json = { "Content-Type": "application/json" };
const invalid = { defined: false, code: "BAD_REQUEST", status: 400, message: "Input validation" };
test.each([
  ["Loom's", answering(JSON.stringify({ json: invalid }), { status: 400, headers: json }), true],
  [
    "a proxy's page",
    answering("<h1>Too large</h1>", { status: 413, headers: { "Content-Type": "text/html" } }),
    false,
  ],
  [
    "a proxy's JSON",
    answering('{"json":{"error":"Bad request"}}', { status: 400, headers: json }),
    false,
  ],
  ["a proxy's, without a word", answering("", { status: 413 }), false],
] as const)("a refusal is Loom's own: %s", async (_whose, answer, is) => {
  const link = new RPCLink({ url: "http://loom.test/rpc", fetch: answer });
  const client = createORPCClient<{ write: () => Promise<unknown> }>(link);
  const error: unknown = await client.write().catch((why: unknown) => why);
  expect(error).toBeInstanceOf(Error);
  expect(isRefusal(error)).toBe(is);
});
