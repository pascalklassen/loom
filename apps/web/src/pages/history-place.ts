// A Page's history in its address (`?history=`), so Back, a reload and a link
// work on it as on any place: the list, then a Version, each a step.

import type { Page } from "@loom/contract";
import type { AnyRouter } from "@tanstack/react-router";
import type { PageSearch } from "../search.ts";
import { withBeside } from "./page-place.ts";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** How many steps back the Page was without its history: closing it goes there. */
    historySteps?: number;
  }
}

const stepsOf = (router: AnyRouter): number | undefined => router.state.location.state.historySteps;

/** Opens the list beside the Page. */
export function openHistory(router: AnyRouter, page: Page): void {
  void router.navigate({
    ...withBeside(router, page, { history: "all" }),
    state: { historySteps: 1 },
  });
}

/** Shows a Version in the Page's place: a step Back can undo, unless one shows already. */
export function showVersion(router: AnyRouter, page: Page, versionId: number): void {
  const { history }: PageSearch = router.state.location.search;
  const replace = typeof history === "number";
  const steps = stepsOf(router);
  void router.navigate({
    ...withBeside(router, page, { history: versionId }),
    replace,
    state: replace ? true : steps === undefined ? {} : { historySteps: steps + 1 },
  });
}

/** Leaves a Version for the list, with the Page as it is now. */
export function backToList(router: AnyRouter, page: Page): void {
  if (stepsOf(router) === 2) router.history.back();
  else void router.navigate({ ...withBeside(router, page, { history: "all" }), replace: true });
}

/** Leaves the history, wherever in it the person is. */
export function closeHistory(router: AnyRouter, page: Page): void {
  const steps = stepsOf(router);
  if (steps) router.history.go(-steps);
  else void router.navigate({ ...withBeside(router, page, {}), replace: true });
}
