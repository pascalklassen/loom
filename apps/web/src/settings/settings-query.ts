// Settings, live from the server. Reads go through Query; a change is a
// mutation that shows at once and rolls back if the server refuses it.

import { t } from "@loom/language";
import { useMutation, useQuery, type QueryClient } from "@tanstack/react-query";
import type { Settings, SettingsPatch } from "@loom/contract";
import { sayWithReason } from "../failure.ts";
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
 * Shows a change before the server has it. What this returns takes it back: these
 * settings alone, and only where nobody has changed them since.
 */
export function showSettings(queryClient: QueryClient, patch: SettingsPatch): () => void {
  const { queryKey } = settingsQuery;
  const before = queryClient.getQueryData<Settings>(queryKey);
  if (!before) return () => {};
  const shown = queryClient.setQueryData<Settings>(queryKey, { ...before, ...patch })!;
  return () => {
    queryClient.setQueryData<Settings>(queryKey, (now) => {
      if (!now) return now;
      const keys = (Object.keys(patch) as (keyof Settings)[]).filter(
        (key) => now[key] === shown[key],
      );
      return { ...now, ...Object.fromEntries(keys.map((key) => [key, before[key]])) };
    });
    // What it was before may itself not have been saved, so the server says it anew.
    void queryClient.invalidateQueries({ queryKey, exact: true });
  };
}

/**
 * Makes `saveSettingsKey` mutations save to the server: shown at once, rolled
 * back with a toast if the server refuses. main.tsx calls this once.
 */
export function registerSettingsMutation(queryClient: QueryClient): void {
  queryClient.setMutationDefaults(saveSettingsKey, {
    mutationFn: (patch: SettingsPatch) => client.settings.update(patch),
    onMutate: (patch: SettingsPatch) => showSettings(queryClient, patch),
    onError: (error, _patch, takeBack) => {
      (takeBack as (() => void) | undefined)?.();
      sayWithReason(t("settings.saveFailed"), error);
    },
  });
}

/** Saves settings from a component. */
export function useSaveSettings(): (patch: SettingsPatch) => void {
  return useMutation<unknown, Error, SettingsPatch>({ mutationKey: saveSettingsKey }).mutate;
}
