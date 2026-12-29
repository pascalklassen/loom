// Has this page kept on the phone, and gives its place to a newer one after an update of
// Loom (worker.js). A new one is taken only whole, and only when that disturbs nobody: as
// the page opens or comes back into sight, before anything is touched. What is written
// outlives it (quick-note-store.ts). Otherwise the next opening has it.

import { useComposerStore, quickNoteKey } from "../../chats/composer-store.ts";
import { useQuickNote } from "../quick-note-store.ts";

const [worker, scope] = ["/quick-note/sw.js", "/quick-note/"];

const isPicker = ({ target }: Event) =>
  target instanceof HTMLInputElement && target.type === "file";

export function keepThisPage(): void {
  // In dev there is no build, so no list of files to keep.
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  /** Since it opened, or came back into sight. */
  let isTouched = false;
  /** The phone's own picker of files is open: a page that goes now would lose what is picked. */
  let isPicking = false;
  let isGivingWay = false;
  let kept: ServiceWorkerRegistration | undefined;

  const giveWay = () => {
    const { saving } = useQuickNote.getState();
    const isAdding = Boolean(useComposerStore.getState().adding[quickNoteKey]?.length);
    // The very first one waits for a moment as well, and has no older page to replace.
    if (!kept?.active || !kept.waiting || isTouched || isPicking || saving || isAdding) return;
    isGivingWay = true;
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has none
    kept.waiting.postMessage("take over");
  };
  /** For a newer one, now: the browser by itself takes its time. */
  const look = () => {
    // Without Loom, or signed out, the page that is kept stays.
    if (kept?.active) kept.update().catch(() => {});
  };
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // The first one takes over a page that is new already.
    if (isGivingWay) location.reload();
  });

  for (const type of ["pointerdown", "keydown"]) {
    document.addEventListener(type, () => (isTouched = true), { capture: true });
  }
  const picks = (now: boolean) => (event: Event) => {
    if (isPicker(event)) isPicking = now;
  };
  document.addEventListener("click", picks(true), { capture: true });
  document.addEventListener("change", picks(false), { capture: true });
  document.addEventListener("cancel", picks(false), { capture: true });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    isTouched = false;
    giveWay();
    look();
  });

  void navigator.serviceWorker.register(worker, { scope }).then(
    (registration) => {
      kept = registration;
      const onceInstalled = () =>
        registration.installing?.addEventListener("statechange", () => giveWay());
      // The browser looks for a new one as the page opens, which may have begun before this.
      onceInstalled();
      registration.addEventListener("updatefound", onceInstalled);
      giveWay();
      look();
    },
    () => {
      // The page works without it, as long as Loom is there; the page says so by itself.
    },
  );
}
