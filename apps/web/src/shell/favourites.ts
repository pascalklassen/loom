// What the person keeps on top of the sidebar: a setting, so every device
// shows the same. A new one goes below the others.

import { withFavourite } from "@loom/contract";
import { toast } from "@loom/ui/components/sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { orpc } from "../rpc/client.ts";
import { showSettings, useSettings } from "../settings/settings-query.ts";
import { isThing } from "./things.tsx";

export interface Favourite {
  is: boolean;
  toggle: () => void;
}

/** Whether the thing at a step is a favourite, and the way to change that; null for what can't be one. */
export function useFavourite(key: string | undefined): Favourite | null {
  const favourites = useSettings()?.favourites;
  const queryClient = useQueryClient();
  const change = useMutation({
    ...orpc.settings.setFavourite.mutationOptions(),
    onMutate: (input) =>
      showSettings(queryClient, { favourites: withFavourite(favourites ?? [], input) }),
    onError: (error, _input, takeBack) => {
      takeBack?.();
      toast.error(`Couldn't change the favourites: ${error.message}`);
    },
  });
  if (!favourites || key === undefined || !isThing(key)) return null;
  const is = favourites.includes(key);
  return { is, toggle: () => change.mutate({ key, is: !is }) };
}
