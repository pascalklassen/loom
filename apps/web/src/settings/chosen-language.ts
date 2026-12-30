// The language, as the person chose it in Settings. A window that speaks another one loads
// anew, so that nothing keeps its old words: not Monaco, and nothing the server said. What
// the person was typing is kept over that, as over any reload.

import type { Settings } from "@loom/contract";
import { spoken } from "@loom/language";
import { QueryObserver, type QueryClient } from "@tanstack/react-query";
import { hintedLanguage, hintLanguage, speakInThisWindow } from "../language.ts";
import { drawAnew } from "./formats.ts";
import { saveSettingsKey } from "./save-settings.ts";
import { settingsQuery } from "./settings-query.ts";

/** Each page of Loom calls this once. `reload` loads the page anew. */
export function followLanguage(
  queryClient: QueryClient,
  reload: () => void = () => location.reload(),
): void {
  const settings = new QueryObserver<Settings>(queryClient, settingsQuery);
  const look = () => {
    const chosen = settings.getCurrentResult().data?.language;
    if (!chosen || chosen === spoken()) return;
    // A choice shows before the server has it, and a reload would keep it from getting there.
    if (queryClient.isMutating({ mutationKey: saveSettingsKey }) > 0) return;
    hintLanguage(chosen);
    if (hintedLanguage() === chosen) return reload();
    // Storage is off, so a load would only bring the first language back, over and over.
    speakInThisWindow(chosen);
    drawAnew();
  };
  settings.subscribe(look);
  queryClient.getMutationCache().subscribe(look);
}
