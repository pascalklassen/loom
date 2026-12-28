// "Find in Page" in the "…" of a Page or a chat: a phone has no Ctrl+F.

import { shortcutLabel } from "../keyboard/shortcut-label.ts";
import { useSettings } from "../settings/settings-query.ts";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { findOnPage } from "./find-here.ts";

export function useFindItem(): TreeMenuItem {
  return {
    label: "Find in Page",
    run: () => findOnPage()?.open(),
    keys: shortcutLabel("find.open", useSettings()?.keybindings),
  };
}
