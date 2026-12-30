// Has this page kept on the phone, and gives its place to a newer one after an update of
// Loom (worker.js). A new one is taken only whole, and only when that disturbs nobody: as
// the page opens or comes back into sight, before anything is touched. Nor does this page go
// while something in it is kept nowhere else. Until then it says that a newer one is here
// (NewPageNotice). When one of several open pages has given way, the others are old, and
// follow in the same way.

import { create } from "zustand";
import { useSending } from "../../attachments/sending.ts";
import { useComposerStore, quickNoteKey } from "../../chats/composer-store.ts";
import { isDraftKept, useQuickNote } from "../quick-note-store.ts";
import { useWaiting } from "../waiting/send-waiting.ts";

export const useNewPage = create<{
  /**
   * What a newer page waits for: `person`, who has this one in use, or `kept`, that nothing
   * would be lost with this one. Null without a newer one.
   */
  waitsFor: "person" | "kept" | null;
  /** Opens it, as the person asks for it. */
  open: () => void;
}>()(() => ({ waitsFor: null, open: () => {} }));

const [worker, scope] = ["/quick-note/sw.js", "/quick-note/"];
/** Not everything tells when it is kept, so that is looked at again. */
const looksAgainMs = 1_000;

const isPicker = ({ target }: Event) =>
  target instanceof HTMLInputElement && target.type === "file";

/** Whether the next page has all that this one has, and nothing is under way. */
const isAllKept = () =>
  isDraftKept() &&
  !useQuickNote.getState().saving &&
  !useComposerStore.getState().adding[quickNoteKey]?.length &&
  useWaiting.getState().sending === null &&
  Object.keys(useSending.getState().notKept).length === 0;

export function keepThisPage(): void {
  // In dev there is no build, so no list of files to keep.
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  /** Since it opened, or came back into sight. */
  let isTouched = false;
  /** The phone's own picker of files is open: a page that goes now would lose what is picked. */
  let isPicking = false;
  let isGivingWay = false;
  /** A newer page has the phone already: this one gave way, or another that is open did. */
  let isOld = false;
  /**
   * Whether the phone gave this page. Until it keeps one the page comes from Loom, whose own
   * worker (public/sw.js) then has it, and is new already as the first one takes it over.
   */
  const isKeptPage = navigator.serviceWorker.controller?.scriptURL.endsWith(worker) ?? false;
  /** Whether one has taken it over since. */
  let hasKeeper = false;
  let kept: ServiceWorkerRegistration | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const giveWay = () => {
    clearTimeout(timer);
    // The very first one waits for a moment as well, and has no older page to replace.
    if (!isOld && !(kept?.active && kept.waiting)) {
      useNewPage.setState({ waitsFor: null });
      return;
    }
    const waitsFor = isAllKept() ? (isTouched || isPicking ? "person" : null) : "kept";
    useNewPage.setState({ waitsFor });
    if (waitsFor) {
      timer = setTimeout(giveWay, looksAgainMs);
      return;
    }
    if (isOld) return location.reload();
    isGivingWay = true;
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has none
    kept!.waiting!.postMessage("take over");
  };
  const open = () => {
    isTouched = false;
    giveWay();
  };
  useNewPage.setState({ open });
  /** For a newer one, now: the browser by itself takes its time. */
  const look = () => {
    // Without Loom, or signed out, the page that is kept stays.
    if (kept?.active) kept.update().catch(() => {});
  };
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    isOld ||= isGivingWay || isKeptPage || hasKeeper;
    hasKeeper = true;
    giveWay();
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
