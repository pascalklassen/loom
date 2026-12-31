// What stands beside a Page is in its address, and so is the View of a Database that
// shows: whoever changes the one keeps the other.

import type { Page } from "@loom/contract";
import type { AnyRouter } from "@tanstack/react-router";
import type { PageSearch } from "../search.ts";
import { pagePlaceLink } from "../shell/links.ts";

/**
 * A Page with its history, a chat or a row beside it, or with none of them. The open one
 * stays as it stands.
 */
export function withBeside(
  router: AnyRouter,
  page: Pick<Page, "id">,
  beside: Pick<PageSearch, "history" | "chat" | "row" | "rowIn">,
) {
  const { pageId } = (router.state.matches.at(-1)?.params ?? {}) as { pageId?: string };
  const { view }: PageSearch = pageId === page.id ? router.state.location.search : {};
  return pagePlaceLink(page, { ...beside, ...(view ? { view } : {}) });
}
