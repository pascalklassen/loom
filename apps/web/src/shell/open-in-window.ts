// "Open in new tab" and "Open in new window", in the "…" of whatever opens as a page, and on
// its row in the sidebar. Only the desktop app has them: a browser opens a link so by itself.

import { t } from "@loom/language";
import type { AnyRouter, NavigateOptions } from "@tanstack/react-router";
import { host } from "../host.ts";
import { windowAddress } from "./copy-link.ts";
import type { TreeMenuItem } from "./tree-menu.tsx";
import { openTab, useWindowTabs } from "./window-tabs.ts";

export const elsewhereItems = (router: AnyRouter, link: NavigateOptions): TreeMenuItem[] => [
  ...(useWindowTabs.getState().tabs.length > 0
    ? [{ label: t("shell.openInNewTab"), run: () => openTab(router.buildLocation(link).href) }]
    : []),
  ...(host.windows
    ? [
        {
          label: t("shell.openInNewWindow"),
          run: () => host.windows!.open(windowAddress(router, link)),
        },
      ]
    : []),
];
