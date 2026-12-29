// "Copy link", in the "…" of an open Page; its row has it as every row does
// (tree.tsx). Pasted into a Page, it is a link to this one (pasted-html.ts).

import type { Page } from "@loom/contract";
import { copyText } from "../shell/copy-text.ts";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { pageAddress } from "./linked-pages.ts";

export const copyLinkItem = (page: Page): TreeMenuItem => ({
  label: "Copy link",
  run: () => copyText(pageAddress(page), "Link"),
});
