import { beforeEach, expect, test } from "vitest";
import { newWorkspaceComposerKey, useComposerStore } from "../chats/composer-store.ts";
import { fillInPick, takePageAlong } from "./filling-in.ts";
import { useNewWorkspaceStore, type Picked } from "./new-workspace-store.ts";

const page: Picked = {
  kind: "page",
  page: { id: "9a000000-0000-4000-8000-000000000001", title: "Greenhouse", icon: null },
};
const issue: Picked = {
  kind: "source",
  source: {
    kind: "issue",
    number: 12,
    title: "Login fails",
    url: "https://github.com/a/b/issues/12",
  },
  headBranch: null,
};
const itsMessage = "Do what this Page describes.";

const messageIn = (projectId: string) =>
  useComposerStore.getState().words[newWorkspaceComposerKey(projectId)] ?? "";
const write = (projectId: string, words: string) =>
  useComposerStore.getState().setWords(newWorkspaceComposerKey(projectId), words);
const draftOf = (projectId: string) => useNewWorkspaceStore.getState().drafts[projectId];

beforeEach(() => {
  useComposerStore.setState(useComposerStore.getInitialState());
  useNewWorkspaceStore.setState(useNewWorkspaceStore.getInitialState());
});

test("a pick brings its name and message, and the next one's take their place", () => {
  fillInPick("loom", issue);
  expect(messageIn("loom")).toContain("#12 Login fails");
  fillInPick("loom", page);
  expect(draftOf("loom")).toMatchObject({ picked: page, name: "Greenhouse" });
  expect(messageIn("loom")).toBe(itsMessage);
  fillInPick("loom", { kind: "branch", name: "spike" });
  expect(messageIn("loom")).toBe("");
});

test("a first message the person wrote stays", () => {
  write("loom", "Only the north side.");
  fillInPick("loom", page);
  expect(messageIn("loom")).toBe("Only the north side.");
});

test("a Page goes along to another Project with its name and message, and leaves nothing behind", () => {
  fillInPick("garden", page);
  useNewWorkspaceStore.getState().update("garden", { name: "The glass house" });
  takePageAlong("garden", "loom");
  expect(draftOf("loom")).toMatchObject({ picked: page, name: "The glass house" });
  expect(messageIn("loom")).toBe(itsMessage);
  expect(draftOf("garden")).toMatchObject({ picked: null, name: "" });
  expect(messageIn("garden")).toBe("");
});

test("what the person wrote in either Project is kept", () => {
  write("loom", "Mind the tests.");
  fillInPick("garden", page);
  takePageAlong("garden", "loom");
  expect(messageIn("loom")).toBe("Mind the tests.");

  write("docs", "Mind the links.");
  write("loom", "Only the north side.");
  takePageAlong("loom", "docs");
  expect(messageIn("docs")).toBe("Only the north side.\n\nMind the links.");
});

test("a Page mentioned in the first message goes along where it stands, and so do its chips", () => {
  const { setWords, addChips } = useComposerStore.getState();
  const [there, here] = ["loom", "garden"].map(newWorkspaceComposerKey) as [string, string];
  const mentioned = { pageId: "9a000000-0000-4000-8000-000000000002", at: { from: 5, to: 9 } };
  const words = { kind: "words", pageId: mentioned.pageId, words: "Peas first" } as const;
  fillInPick("garden", page);
  setWords(here, "Read Beds", [mentioned]);
  addChips(here, [words]);
  setWords(there, "As Beds says", [{ ...mentioned, at: { from: 3, to: 7 } }]);
  takePageAlong("garden", "loom");
  expect(messageIn("loom")).toBe("Read Beds\n\nAs Beds says");
  const { mentions, chips } = useComposerStore.getState();
  expect(mentions[there]).toEqual([mentioned, { ...mentioned, at: { from: 14, to: 18 } }]);
  expect(chips[there]).toEqual([words]);
  expect(chips[here] ?? []).toEqual([]);
});

test("a message the person emptied stays empty", () => {
  fillInPick("garden", page);
  write("garden", "");
  takePageAlong("garden", "loom");
  expect(messageIn("loom")).toBe("");
});

test("an issue stays with its Project", () => {
  fillInPick("loom", issue);
  takePageAlong("loom", "docs");
  expect(draftOf("docs")).toBeUndefined();
  expect(draftOf("loom")).toMatchObject({ picked: issue });
});
