import { speaking } from "@loom/language";
import type { MenuItemConstructorOptions } from "electron";
import { beforeEach, expect, test, vi } from "vitest";
import { textMenu, type Clicked } from "./text-menu.ts";

const actions = {
  replaceMisspelling: vi.fn<(word: string) => void>(),
  addToDictionary: vi.fn<(word: string) => void>(),
  cut: vi.fn<() => void>(),
  copy: vi.fn<() => void>(),
  paste: vi.fn<() => void>(),
  pasteAndMatchStyle: vi.fn<() => void>(),
  selectAll: vi.fn<() => void>(),
};
beforeEach(() => vi.clearAllMocks());

const field: Clicked = {
  isEditable: true,
  selectionText: "",
  misspelledWord: "",
  dictionarySuggestions: [],
  editFlags: {
    canCut: false,
    canCopy: false,
    canPaste: true,
    canSelectAll: true,
    canEditRichly: false,
  },
};
const names = (items: MenuItemConstructorOptions[]) =>
  items.map((item) => (item.type === "separator" ? "-" : item.label));
const click = (items: MenuItemConstructorOptions[], label: string) =>
  (items.find((item) => item.label === label)!.click as () => void)();

test("a field offers Cut, Copy, Paste and Select All, and only what can be done now", () => {
  const items = textMenu(field, actions);
  expect(names(items)).toEqual(["Cut", "Copy", "Paste", "-", "Select All"]);
  expect(items.filter((item) => item.enabled === false).map((item) => item.label)).toEqual([
    "Cut",
    "Copy",
  ]);
  click(items, "Paste");
  expect(actions.paste).toHaveBeenCalledOnce();
});

test("a Page's text can be pasted into without the look it was copied with", () => {
  const items = textMenu(
    { ...field, editFlags: { ...field.editFlags, canEditRichly: true } },
    actions,
  );
  expect(names(items)).toContain("Paste as Plain Text");
  click(items, "Paste as Plain Text");
  expect(actions.pasteAndMatchStyle).toHaveBeenCalledOnce();
});

test("a word that is spelled wrong has its corrections first, the likeliest five", () => {
  const wrong = {
    ...field,
    misspelledWord: "recieve",
    dictionarySuggestions: ["receive", "relieve", "reverie", "deceive", "recede", "recipe"],
  };
  const items = textMenu(wrong, actions);
  expect(names(items).slice(0, 8)).toEqual([
    "receive",
    "relieve",
    "reverie",
    "deceive",
    "recede",
    "-",
    "Add to Dictionary",
    "-",
  ]);
  click(items, "receive");
  expect(actions.replaceMisspelling).toHaveBeenCalledWith("receive");
  click(items, "Add to Dictionary");
  expect(actions.addToDictionary).toHaveBeenCalledWith("recieve");
});

test("a wrong word nobody knows a correction for can still be added", () => {
  const items = speaking("de-DE", () => textMenu({ ...field, misspelledWord: "Xqz" }, actions));
  expect(items[0]).toMatchObject({ label: "Keine Vorschläge", enabled: false });
  expect(names(items)).toContain("Zum Wörterbuch hinzufügen");
});

test("text that is only read offers Copy for what is selected, and no menu for nothing", () => {
  const read = { ...field, isEditable: false };
  const selected = {
    ...read,
    selectionText: "Beds",
    editFlags: { ...read.editFlags, canCopy: true },
  };
  expect(names(textMenu(selected, actions))).toEqual(["Copy"]);
  expect(textMenu(read, actions)).toEqual([]);
  expect(textMenu({ ...read, selectionText: "\n" }, actions)).toEqual([]);
});
