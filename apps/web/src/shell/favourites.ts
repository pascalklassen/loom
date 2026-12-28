// What the person keeps on top of the sidebar: a setting, so every device
// shows the same. A new one goes below the others.

import { useSaveSettings, useSettings } from "../settings/settings-query.ts";
import { isThing } from "./things.tsx";

export interface Favourite {
  is: boolean;
  toggle: () => void;
}

/** Whether the thing at a step is a favourite, and the way to change that; null for what can't be one. */
export function useFavourite(key: string | undefined): Favourite | null {
  const favourites = useSettings()?.favourites;
  const save = useSaveSettings();
  if (!favourites || key === undefined || !isThing(key)) return null;
  const is = favourites.includes(key);
  return {
    is,
    toggle: () =>
      save({ favourites: is ? favourites.filter((each) => each !== key) : [...favourites, key] }),
  };
}
