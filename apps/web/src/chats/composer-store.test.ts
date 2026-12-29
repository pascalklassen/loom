import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { homeComposerKey, isWritten, useComposerStore } from "./composer-store.ts";

const beds = "9a000000-0000-4000-8000-0000000000b1";
const notes = "9a000000-0000-4000-8000-0000000000b2";
const store = () => useComposerStore.getState();

beforeEach(() => useComposerStore.setState(useComposerStore.getInitialState()));
afterEach(() => vi.unstubAllGlobals());

test("a message that couldn't be sent comes back before the next, each with the Pages in it", () => {
  store().setWords("chat", "Look at Beds", [{ pageId: beds, at: { from: 8, to: 12 } }]);
  store().addChips("chat", [{ kind: "words", pageId: beds, words: "Peas" }]);
  const sent = store().take("chat");
  expect(isWritten("chat")).toBe(false);
  expect(store().mentions["chat"]).toEqual([]);

  store().setWords("chat", "And Notes", [{ pageId: notes, at: { from: 4, to: 9 } }]);
  store().restore("chat", sent);
  const { words, mentions, chips } = store();
  expect(words["chat"]).toBe("Look at Beds\n\nAnd Notes");
  expect(
    mentions["chat"]?.map(({ pageId, at }) => [pageId, words["chat"]?.slice(at.from, at.to)]),
  ).toEqual([
    [beds, "Beds"],
    [notes, "Notes"],
  ]);
  expect(chips["chat"]).toEqual([{ kind: "words", pageId: beds, words: "Peas" }]);
});

test("a file that is still being made ready goes along to the chat that has started", () => {
  const [photo, seeds] = [new File(["1"], "beds.jpg"), new File(["2"], "beds.jpg")];
  store().startAdding("new", [photo, seeds]);
  expect(isWritten("new")).toBe(true);
  store().handOn("new", "chat");
  expect(isWritten("new")).toBe(false);
  expect(store().doneAdding(photo)).toBe("chat");
  expect(store().adding["chat"]).toEqual([seeds]);
  expect(store().doneAdding(photo)).toBeUndefined();
});

test("words for a chat across all Projects come below what Home's composer holds, whose Pages stay", () => {
  store().setWords(homeComposerKey, "Look at Beds", [{ pageId: beds, at: { from: 8, to: 12 } }]);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  store().askAcrossProjects("Winter reading");
  expect(store().words[homeComposerKey]).toBe("Look at Beds\nWinter reading");
  expect(store().mentions[homeComposerKey]).toEqual([{ pageId: beds, at: { from: 8, to: 12 } }]);
  expect(store().projects[homeComposerKey]).toBeNull();
  expect(store().focusAsked).toBe(homeComposerKey);
});
