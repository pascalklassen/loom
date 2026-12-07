// Saving settings by mutation key. The mutation itself (optimistic update,
// rollback, the call) is registered once as Query's default for this key in
// settings-query.ts, so code that only saves needn't import the RPC client.

import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import type { SettingsPatch } from "@loom/contract";

export const saveSettingsKey = ["settings", "update"] as const;

/** Saves settings from outside React, such as a keyboard action. */
export function saveSettings(queryClient: QueryClient, patch: SettingsPatch): void {
  const observer = new MutationObserver<unknown, Error, SettingsPatch>(queryClient, {
    mutationKey: saveSettingsKey,
  });
  observer.mutate(patch).catch(() => {
    // The default's onError has told the person.
  });
}
