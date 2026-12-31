// What a right-click on text offers: corrections for a word that is spelled wrong, and
// Cut, Copy and Paste. Pure, so it is testable without Electron; right-click.ts opens it.

import { t } from "@loom/language";
import type { ContextMenuParams, MenuItemConstructorOptions } from "electron";

/** What Chromium says about the place that was clicked. */
export type Clicked = Pick<
  ContextMenuParams,
  "isEditable" | "selectionText" | "misspelledWord" | "dictionarySuggestions"
> & {
  editFlags: Pick<
    ContextMenuParams["editFlags"],
    "canCut" | "canCopy" | "canPaste" | "canSelectAll" | "canEditRichly"
  >;
};

export interface TextActions {
  replaceMisspelling(word: string): void;
  addToDictionary(word: string): void;
  cut(): void;
  copy(): void;
  paste(): void;
  pasteAndMatchStyle(): void;
  selectAll(): void;
}

/** Chromium can have more, each less likely than the one before. */
const mostSuggestions = 5;

/** The menu's items; none where there is nothing to offer. */
export function textMenu(at: Clicked, actions: TextActions): MenuItemConstructorOptions[] {
  if (!at.isEditable) return at.selectionText.trim() ? [copy(at, actions)] : [];
  return [
    ...corrections(at, actions),
    {
      label: t("desktop.cut"),
      accelerator: "CmdOrCtrl+X",
      enabled: at.editFlags.canCut,
      click: () => actions.cut(),
    },
    copy(at, actions),
    {
      label: t("desktop.paste"),
      accelerator: "CmdOrCtrl+V",
      enabled: at.editFlags.canPaste,
      click: () => actions.paste(),
    },
    ...(at.editFlags.canEditRichly
      ? [
          {
            label: t("desktop.pasteAsText"),
            accelerator: "CmdOrCtrl+Shift+V",
            enabled: at.editFlags.canPaste,
            click: () => actions.pasteAndMatchStyle(),
          },
        ]
      : []),
    { type: "separator" },
    {
      label: t("desktop.selectAll"),
      accelerator: "CmdOrCtrl+A",
      enabled: at.editFlags.canSelectAll,
      click: () => actions.selectAll(),
    },
  ];
}

const copy = (at: Clicked, actions: TextActions): MenuItemConstructorOptions => ({
  label: t("desktop.copy"),
  accelerator: "CmdOrCtrl+C",
  enabled: at.editFlags.canCopy,
  click: () => actions.copy(),
});

function corrections(
  { misspelledWord, dictionarySuggestions }: Clicked,
  actions: TextActions,
): MenuItemConstructorOptions[] {
  if (!misspelledWord) return [];
  const words = dictionarySuggestions.slice(0, mostSuggestions);
  return [
    ...(words.length > 0
      ? words.map((word) => ({ label: word, click: () => actions.replaceMisspelling(word) }))
      : [{ label: t("desktop.noSuggestions"), enabled: false }]),
    { type: "separator" },
    {
      label: t("desktop.addToDictionary"),
      click: () => actions.addToDictionary(misspelledWord),
    },
    { type: "separator" },
  ];
}
