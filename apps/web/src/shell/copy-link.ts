// "Copy link", in the "…" of whatever opens as a page, and on its row in the sidebar.
// Pasted into a Page, the address is a link to the thing itself (pages/pasted-html.ts).

import { t } from "@loom/language";
import type { AnyRouter, NavigateOptions } from "@tanstack/react-router";
import { copyText } from "./copy-text.ts";
import type { TreeMenuItem } from "./tree-menu.tsx";

/** An address for other programs: this window's, which leads to the same Loom. */
export const windowAddress = (router: AnyRouter, link: NavigateOptions): string =>
  new URL(router.buildLocation(link).href, window.location.origin).href;

export const copyLinkItem = (router: AnyRouter, link: NavigateOptions): TreeMenuItem => ({
  label: t("shell.copyLink"),
  run: () => copyText(windowAddress(router, link), "link"),
});
