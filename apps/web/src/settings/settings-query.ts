// Settings, live from the server (plan step 3.6). Reads go through Query; a
// change is a mutation that shows at once and rolls back if the server
// refuses it (docs/decisions/frontend-state.md).

import { toast } from "@loom/ui/components/sonner";
import { useMutation, useQuery, type QueryClient } from "@tanstack/react-query";
import type { Settings, SettingsPatch } from "@loom/contract";
import { liveQueryOptions, streamOf } from "../live/live-query.ts";
import { client } from "../rpc/client.ts";
import { saveSettingsKey } from "./save-settings.ts";

export const settingsQuery = liveQueryOptions<Settings, SettingsPatch>({
  queryKey: ["settings"],
  open: (resumeFrom, signal) =>
    streamOf(client.settings.get(undefined, { lastEventId: resumeFrom, signal })),
  apply: (current, patch) => ({ ...current, ...patch }),
});

/** Every setting, or undefined until the first snapshot. */
export function useSettings(): Settings | undefined {
  return useQuery(settingsQuery).data;
}

/**
 * Makes `saveSettingsKey` mutations save to the server: shown at once, rolled
 * back with a toast if the server refuses. main.tsx calls this once.
 */
export function registerSettingsMutation(queryClient: QueryClient): void {
  queryClient.setMutationDefaults(saveSettingsKey, {
    mutationFn: (patch: SettingsPatch) => client.settings.update(patch),
    onMutate: (patch: SettingsPatch) => {
      const before = queryClient.getQueryData<Settings>(settingsQuery.queryKey);
      if (before) queryClient.setQueryData(settingsQuery.queryKey, { ...before, ...patch });
      return { before };
    },
    onError: (error, _patch, context) => {
      const before = (context as { before?: Settings } | undefined)?.before;
      if (before) queryClient.setQueryData(settingsQuery.queryKey, before);
      toast.error(`Couldn't save the setting: ${error.message}`);
    },
  });
}

/** Saves settings from a component. */
export function useSaveSettings(): (patch: SettingsPatch) => void {
  return useMutation<unknown, Error, SettingsPatch>({ mutationKey: saveSettingsKey }).mutate;
}
