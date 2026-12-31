// What darkens the whole window says so: it stands in it, like `Leaving`, and draws nothing.
// The desktop window's own buttons are drawn over the page, so nothing on the page can cover
// them: they are painted in the darkened colours instead (apps/web/src/shell/title-bar.ts).
// Nor can it cover what the window is dragged by, which `data-dims` lifts (globals.css).

import * as React from "react";

let dimming: readonly HTMLElement[] = [];
const listeners = new Set<() => void>();

function change(next: readonly HTMLElement[]): void {
  dimming = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** `of` is what covers the window, with the shade as its background. */
function Dims({ of }: { of: React.RefObject<HTMLElement | null> }): null {
  // No layout effect: what it stands in is known only after those.
  React.useEffect(() => {
    const element = of.current;
    if (!element) return;
    element.dataset["dims"] = "";
    change([...dimming, element]);
    return () => change(dimming.filter((each) => each !== element));
  }, [of]);
  return null;
}

/** All that darkens the window now, the first one lowest, kept current while mounted. */
function useDimming(): readonly HTMLElement[] {
  return React.useSyncExternalStore(subscribe, () => dimming);
}

export { Dims, useDimming };
