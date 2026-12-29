// What stands beside a Page is in its address, and so is the View of a Database that
// shows: whoever changes the one keeps the other.

import type { Page } from "@loom/contract";
import type { AnyRouter } from "@tanstack/react-router";
import type { PageSearch } from "../search.ts";
import { pagePlaceLink } from "../shell/links.ts";

/** The open Page as it stands, with its history or a chat beside it, or with neither. */
export function withBeside(
  router: AnyRouter,
  page: Pick<Page, "id">,
  beside: Pick<PageSearch, "history" | "chat">,
) {
  const { view }: PageSearch = router.state.location.search;
  return pagePlaceLink(page, { ...beside, ...(view ? { view } : {}) });
}
