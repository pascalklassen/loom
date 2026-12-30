// What a reload has again of the quick note being written. localStorage says at once what is
// kept; a file takes a moment more, and may find no room.

import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { AttachmentServer } from "../attachments/attachment-server.ts";
import { quickNoteKey, useComposerStore } from "../chats/composer-store.ts";
import { device } from "../kept-in-memory.ts";

vi.mock("../kept-on-device.ts", () => import("../kept-in-memory.ts"));
const kept = new Map<string, string>();
let isStorageFull = false;
vi.stubGlobal("localStorage", {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => {
    if (isStorageFull) throw new DOMException("No room", "QuotaExceededError");
    kept.set(key, value);
  },
});
vi.stubGlobal("addEventListener", () => {});
// It reads what is kept as it loads.
const { isDraftKept, takeKept, useQuickNote } = await import("./quick-note-store.ts");
const { isKept, sendAttachment, stopSending, useSending } =
  await import("../attachments/sending.ts");

const draft = () =>
  JSON.parse(kept.get("loom.quick-note") ?? "null") as { words: string; files: { name: string }[] };
const namesInDraft = () => draft().files.map(({ name }) => name);

let arrives = () => {};
/** Has each file once `arrives` is called. */
const server = (): AttachmentServer => {
  const { promise, resolve } = Promise.withResolvers<void>();
  arrives = resolve;
  const begin = (_id: string, size: number) => promise.then(() => ({ have: size, here: true }));
  return { begin } as Partial<AttachmentServer> as AttachmentServer;
};

const photo = { kind: "attachment", id: "a".repeat(64), name: "gate.jpg", size: 5 } as const;
/** As picking one does (chats/message-files.ts). */
function addPhoto(): void {
  sendAttachment(server(), photo.id, new Blob(["photo"]));
  useComposerStore.getState().addChips(quickNoteKey, [photo]);
}

beforeEach(() => {
  device.isFull = false;
  useComposerStore.getState().setWords(quickNoteKey, "The gate");
});
afterEach(async () => {
  arrives();
  useComposerStore.getState().removeChip(quickNoteKey, photo);
  stopSending(photo.id);
  await vi.waitUntil(() => Object.keys(useSending.getState().files).length === 0);
});

test("a photo is in the draft only once this device keeps it", async () => {
  addPhoto();
  expect(draft()).toMatchObject({ words: "The gate", files: [] });
  expect(isDraftKept()).toBe(false);
  await vi.waitFor(() => expect(namesInDraft()).toEqual(["gate.jpg"]));
  expect(isDraftKept()).toBe(true);
  useComposerStore.getState().removeChip(quickNoteKey, photo);
  expect(namesInDraft()).toEqual([]);
});

test("without room for it that is said at once, and it is in the draft when Loom has it", async () => {
  device.isFull = true;
  addPhoto();
  await vi.waitFor(() => expect(useSending.getState().notKept).toEqual({ [photo.id]: "gate.jpg" }));
  useComposerStore.getState().setWords(quickNoteKey, "The gate, again");
  expect(draft()).toMatchObject({ words: "The gate, again", files: [] });
  expect(isDraftKept()).toBe(false);

  // What another window writes doesn't take it from this one.
  kept.set("loom.quick-note", JSON.stringify({ ...draft(), words: "From there" }));
  takeKept();
  expect(useComposerStore.getState().words[quickNoteKey]).toBe("From there");
  expect(useComposerStore.getState().chips[quickNoteKey]).toEqual([photo]);

  arrives();
  await vi.waitFor(() => expect(namesInDraft()).toEqual(["gate.jpg"]));
  expect(useSending.getState().notKept).toEqual({});
});

test("one that is taken out before there is known to be no room for it is nothing to wait for", async () => {
  device.isFull = true;
  addPhoto();
  useComposerStore.getState().removeChip(quickNoteKey, photo);
  expect(await isKept(photo.id)).toBe(true);
  expect(useSending.getState().notKept).toEqual({});
});

test("words that find no room here are known not to be kept", () => {
  const { setWords } = useComposerStore.getState();
  isStorageFull = true;
  setWords(quickNoteKey, "The gate, once more");
  expect(isDraftKept()).toBe(false);
  isStorageFull = false;
  setWords(quickNoteKey, "The gate, and more");
  expect(isDraftKept()).toBe(true);
});

test("a draft from before there were rows is a Task again, and a row has its values again", () => {
  const { databaseId, due } = { databaseId: crypto.randomUUID(), due: "2026-12-30" };
  const old = { words: "The gate", files: [], databaseId, due, tried: null };
  kept.set("loom.quick-note", JSON.stringify({ ...old, isTask: true }));
  takeKept();
  expect(useQuickNote.getState()).toMatchObject({ as: "task", databaseId, due, values: {} });
  const height = { property: crypto.randomUUID(), name: "Height", words: "12,50" };
  useQuickNote.setState({ as: "row", values: { [height.property]: height } });
  // A page from before there were rows reads it too.
  expect(draft()).toMatchObject({ isTask: false, as: "row" });
  useQuickNote.setState({ as: "note", values: {} });
  const row = { ...old, isTask: false, as: "row", values: { [height.property]: height } };
  kept.set("loom.quick-note", JSON.stringify(row));
  takeKept();
  expect(useQuickNote.getState()).toMatchObject({ as: "row", values: row.values });
});
