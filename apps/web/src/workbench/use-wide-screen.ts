// Whether the screen is wide enough for the sidebar and the beside pane
// (Tailwind's `md`, 48rem). Below it, Loom lays out for a phone (plan step 6.7).

import { useSyncExternalStore } from "react";

const wide = "(min-width: 48rem)";

function subscribe(listener: () => void): () => void {
  const list = matchMedia(wide);
  list.addEventListener("change", listener);
  return () => list.removeEventListener("change", listener);
}

export function useWideScreen(): boolean {
  return useSyncExternalStore(subscribe, () => matchMedia(wide).matches);
}
