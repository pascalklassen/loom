// Whether there is a page to go forward to: the browser's history says what is
// behind, but not what is ahead. A tab of the desktop app knows its own steps.

import { useRouter, type RouterHistory } from "@tanstack/react-router";
import { useEffect } from "react";
import { create } from "zustand";
import { hasAhead, useWindowTabs } from "./window-tabs.ts";

/** Set by the top bar, for its Forward and for the "Go forward" action. */
export const useForward = create<{ ahead: boolean }>()(() => ({ ahead: false }));

/** What the browser says after a reload; one that can't say keeps Forward on offer. */
const browserHasMore = () => window.navigation?.canGoForward ?? true;

// oxlint-disable-next-line no-underscore-dangle
const placeOf = (location: RouterHistory["location"]) => location.state.__TSR_index;

/** Follows `history` from now on; returns what stops it. */
function follow(history: RouterHistory): () => void {
  if (useWindowTabs.getState().tabs.length > 0) {
    const say = () => useForward.setState({ ahead: hasAhead(useWindowTabs.getState()) });
    say();
    return useWindowTabs.subscribe(say);
  }
  // The furthest place forward leads to; not known while it was reached before a reload.
  let end = browserHasMore() ? Infinity : placeOf(history.location);
  useForward.setState({ ahead: placeOf(history.location) < end });
  return history.subscribe(({ location, action }) => {
    const at = placeOf(location);
    // A new place drops what was ahead of the last one.
    if (action.type === "PUSH") end = at;
    else if (end === Infinity) end = browserHasMore() ? Infinity : at;
    else end = Math.max(end, at);
    useForward.setState({ ahead: at < end });
  });
}

export function useCanGoForward(): boolean {
  const { history } = useRouter();
  useEffect(() => follow(history), [history]);
  return useForward((state) => state.ahead);
}
