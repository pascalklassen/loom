// "Open in new window", in the "…" of whatever opens as a page, and on its row in the
// sidebar. Only the desktop app has it: a browser has tabs of its own, by Ctrl+click too.

import { t } from "@loom/language";
import type { AnyRouter, NavigateOptions } from "@tanstack/react-router";
import { host } from "../host.ts";
import { windowAddress } from "./copy-link.ts";
import type { TreeMenuItem } from "./tree-menu.tsx";

export const newWindowItems = (router: AnyRouter, link: NavigateOptions): TreeMenuItem[] =>
  host.windows
    ? [
        {
          label: t("shell.openInNewWindow"),
          run: () => host.windows!.open(windowAddress(router, link)),
        },
      ]
    : [];
