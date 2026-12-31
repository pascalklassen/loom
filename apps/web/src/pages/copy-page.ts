// "Copy as Markdown", in a Page's "…" and in the menu of its row in the sidebar: all it
// says, with its headings, looks and links, for a program that takes Markdown. The server
// writes it, since it knows what links lead to and what the rows of a View hold.

import type { Page } from "@loom/contract";
import { t } from "@loom/language";
import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import { atOnce } from "../databases/database-query.ts";
import { orpc } from "../rpc/client.ts";
import { copyOnceThere } from "../shell/copy-text.ts";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { allSent } from "./unsent-store.ts";

export const copyMarkdownItem = (queryClient: QueryClient, page: Page): TreeMenuItem => ({
  label: t("pages.menu.copyAsMarkdown"),
  run: () => copyOnceThere(markdownOf(queryClient, page.id), "markdown"),
});

async function markdownOf(queryClient: QueryClient, pageId: string): Promise<string> {
  // The server writes down what it has, so the last words have to be there.
  if (!(await allSent(pageId))) throw new Error(t("templates.lastNotSent"));
  const asking = new MutationObserver(queryClient, orpc.page.markdown.mutationOptions(atOnce));
  const { markdown } = await asking.mutate({ pageId, origin: window.location.origin });
  return markdown;
}
