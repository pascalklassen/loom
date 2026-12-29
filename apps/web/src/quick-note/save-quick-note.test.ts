import type { QuickNote, QuickNoteAnswer } from "@loom/contract";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { AttachmentServer } from "../attachments/attachment-server.ts";
import { quickNoteKey, useComposerStore } from "../chats/composer-store.ts";

const kept = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => void kept.set(key, value),
});
vi.stubGlobal("addEventListener", () => {});
// They read what is kept as they load.
const { useQuickNote } = await import("./quick-note-store.ts");
const { saveQuickNote } = await import("./save-quick-note.ts");

const server = {} as AttachmentServer;
const written: QuickNoteAnswer = { outcome: "written", page: null, day: "2026-12-28" };

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

test("a server that hangs doesn't keep the words, and Save sends the same note again", async () => {
  const { setWords } = useComposerStore.getState();
  setWords(quickNoteKey, "Ask the landlord");
  const write = vi.fn<(note: QuickNote) => Promise<QuickNoteAnswer>>();
  write.mockReturnValueOnce(new Promise(() => {})).mockResolvedValueOnce(written);

  void saveQuickNote(server, write, null);
  await vi.advanceTimersByTimeAsync(14_000);
  expect(useQuickNote.getState()).toMatchObject({ saving: true, outcome: null });
  await vi.advanceTimersByTimeAsync(1_000);
  expect(useQuickNote.getState()).toMatchObject({
    saving: false,
    outcome: { kind: "failed", why: "Loom doesn't answer." },
  });
  expect(useComposerStore.getState().words[quickNoteKey]).toBe("Ask the landlord");

  await saveQuickNote(server, write, null);
  const [[first], [again]] = write.mock.calls as [[QuickNote], [QuickNote]];
  expect(again).toEqual(first);
  expect(useQuickNote.getState().outcome).toMatchObject({ kind: "saved" });
  expect(vi.getTimerCount()).toBe(0);
});
