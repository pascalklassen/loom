// Loom's own icons and their words, which are loaded once one is shown or picked: they are
// large, and many Pages have none. The drawings come in files of a hundred, in the order the
// picker shows them, so a Page with one icon loads one of them.

import { drawnTogether, iconNames } from "@loom/contract";
import { useSyncExternalStore } from "react";

interface Loaded<Its> {
  subscribe: (tell: () => void) => () => void;
  /** Null until it is there. */
  now: () => Its | null;
}

/** What `load` brings, for every component that asks. */
function loadedOnce<Its>(load: () => Promise<Its>): Loaded<Its> {
  let loaded: Its | null = null;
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
  return {
    subscribe: (tell) => {
      waiting.add(tell);
      void start();
      return () => void waiting.delete(tell);
    },
    now: () => loaded,
  };
}

const useLoaded = <Its>({ subscribe, now }: Loaded<Its>): Its | null =>
  useSyncExternalStore(subscribe, now);

const files = import.meta.glob<string[]>("./material-icons/*.json", { import: "default" });
const drawings = Array.from({ length: Math.ceil(iconNames.length / drawnTogether) }, (_, file) =>
  loadedOnce(files[`./material-icons/${file}.json`]!),
);
const places = new Map(iconNames.map((name, place) => [name, place]));

/** Whether it is one of `iconNames`, and not one of Lucide's that a Page still has. */
export const isLoomsOwn = (name: string): boolean => places.has(name);

/** The outline of one of `iconNames`, once it is loaded. */
export function useOutline(name: string): string | null {
  const place = places.get(name)!;
  const file = useLoaded(drawings[Math.floor(place / drawnTogether)]!);
  return file?.[place % drawnTogether] ?? null;
}

const lucide = loadedOnce(() => import("./drawn-lucide.ts"));
export const useDrawnLucide = () => useLoaded(lucide);

const list = loadedOnce(() => import("./icon-list.ts"));
export const useIconList = () => useLoaded(list);
