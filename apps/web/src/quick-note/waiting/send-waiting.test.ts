// The quick notes that wait on a device, with a Loom that answers as the real one does:
// `fetch` throws a TypeError when it can't be reached, and oRPC an ORPCError for the rest.

import type { AttachmentArrival, Page, QuickNote, QuickNoteAnswer } from "@loom/contract";
import { createORPCClient, ORPCError } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { AttachmentServer } from "../../attachments/attachment-server.ts";
import type { LoomIs } from "./loom-there.ts";
import type { NotesServer } from "./notes-server.ts";

vi.mock("../../kept-on-device.ts", () => import("../../kept-in-memory.ts"));
const screen = Object.assign(new EventTarget(), { visibilityState: "visible" });
vi.stubGlobal("document", screen);
vi.stubGlobal("window", new EventTarget());
const { isRefusal, keepWaiting, sendWithoutGone, startSendingNotes, useWaiting } =
  await import("./send-waiting.ts");
const { waitingNotes } = await import("./kept-notes.ts");
const { keptFile } = await import("../../attachments/kept-files.ts");
const { sendAttachment, useSending } = await import("../../attachments/sending.ts");

class Loom implements NotesServer {
  is: LoomIs = "awake";
  /** The words of those it wrote, in turn. */
  readonly written: string[] = [];
  answers: (note: QuickNote) => QuickNoteAnswer | null = () => null;
  isThere = async () => this.is;
  write = async (note: QuickNote): Promise<QuickNoteAnswer> => {
    const answer = this.answers(note);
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

beforeEach(() => {
  loom = new Loom();
  files = new Files();
  useWaiting.setState(useWaiting.getInitialState());
});
afterEach(async () => {
  loom.answers = () => null;
  loom.is = "awake";
  screen.dispatchEvent(new Event("visibilitychange"));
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
