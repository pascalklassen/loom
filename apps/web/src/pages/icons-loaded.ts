// Loom's own icons and their words, which are loaded once one is shown or picked: they are
// large, and many Pages have none.

import { useSyncExternalStore } from "react";

/** What `load` brings, for every component that asks; null until it is there. */
function loadedOnce<Loaded>(load: () => Promise<Loaded>) {
  let loaded: Loaded | null = null;
  let loading = false;
  const waiting = new Set<() => void>();
  const start = async () => {
    if (loaded || loading) return;
    loading = true;
    try {
      loaded = await load();
      for (const tell of waiting) tell();
    } catch {
      // Without a connection. The next one that is shown tries again.
    } finally {
      loading = false;
    }
  };
  const subscribe = (tell: () => void) => {
    waiting.add(tell);
    void start();
    return () => void waiting.delete(tell);
  };
  return () => useSyncExternalStore(subscribe, () => loaded);
}

export const useDrawnIcons = loadedOnce(() => import("./drawn-icons.ts"));
export const useIconList = loadedOnce(() => import("./icon-list.ts"));
