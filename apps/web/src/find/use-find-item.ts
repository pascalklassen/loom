// "Find in Page" in the "…" of a Page or a chat: a phone has no Ctrl+F.

import { t } from "@loom/language";
import { shortcutLabel } from "../keyboard/shortcut-label.ts";
import { useSettings } from "../settings/settings-query.ts";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { findBeside, findOnPage } from "./find-here.ts";

/** For the Page or chat the page is, or for the one that stands `beside` it. */
export function useFindItem({ beside = false } = {}): TreeMenuItem {
  return {
    label: t("find.inPage"),
    run: () => (beside ? findBeside() : findOnPage())?.open(),
    keys: shortcutLabel("find.open", useSettings()?.keybindings),
  };
}
