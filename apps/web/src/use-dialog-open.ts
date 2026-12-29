// Whether a dialog is open over the page, whichever component shows it: Radix puts
// each into <body>, so that is where they are looked for.

import { useSyncExternalStore } from "react";

export function useDialogOpen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => document.querySelector("body > [role=dialog]") !== null,
  );
}

function subscribe(changed: () => void): () => void {
  const observer = new MutationObserver(changed);
  observer.observe(document.body, { childList: true });
  return () => observer.disconnect();
}
