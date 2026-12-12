// How a panel opens a tab. In the docked workbench it goes through Loom's tab
// rules on dockview, so a preview replaces the last one; without docking (a
// phone) it is a navigation to the tab, which the column then shows.

import type { PanelParams } from "@loom/contract";
import { useRouter } from "@tanstack/react-router";
import { createContext, use } from "react";
import { openTab } from "./open-tab.ts";
import { panelId } from "./panel-kinds.ts";

export type TabOpener = (params: PanelParams) => void;

/** Set by the docked workbench; absent elsewhere. */
export const TabOpenerContext = createContext<TabOpener | null>(null);

export function useTabOpener(): TabOpener {
  const docked = use(TabOpenerContext);
  const router = useRouter();
  return docked ?? ((params) => openTab(router, panelId(params)));
}
