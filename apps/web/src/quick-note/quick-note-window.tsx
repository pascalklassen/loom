// The Quick note box in the desktop app's small window, which a shortcut opens from any
// program (apps/desktop/src/main/quick-note-window.ts). Saving closes it, and Esc closes
// it and keeps the words, also while they are being saved. The window is only hidden then, so whatever the next opening
// shows has to be there before.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { useShownSide, useShownTheme } from "@loom/ui/lib/document-theme";
import { cn } from "@loom/ui/lib/class-names";
import { X } from "lucide-react";
import {
  Fragment,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
  type RefObject,
} from "react";
import { host } from "../host.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { hexOf } from "../shell/title-bar.ts";
import { startAnew, useQuickNote } from "./quick-note-store.ts";
import { QuickNote } from "./quick-note.tsx";

/** What stands in for the box while Loom has nothing to save it to (backups/restore-gate.tsx). */
type Gate = ComponentType<{ children: ReactNode; onAnotherLoom: () => void }>;
const reload = () => location.reload();
const open: Gate = ({ children }) => children;

export function QuickNoteWindow({ gate: Gate = open }: { gate?: Gate }) {
  // Each opening has a box of its own: nothing is open over it, and its field has the focus.
  const [opening, setOpening] = useState(0);
  const isSaved = useQuickNote((state) => state.outcome?.kind === "saved");

  const saving = useQuickNote((state) => state.saving);
  /** Closed before the answer was there: the next opening says what came of it. */
  const leftIt = useRef(false);

  const close = () => {
    leftIt.current = useQuickNote.getState().saving;
    startAnew();
    setOpening((before) => before + 1);
    host.quickNoteWindow.close();
  };
  const onceSaved = useEffectEvent(() => (leftIt.current ? startAnew({ says: true }) : close()));
  useEffect(() => {
    if (saving) leftIt.current = false;
    else if (isSaved) onceSaved();
  }, [isSaved, saving]);

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    // What is open over the box, a calendar or a menu, took it already.
    if (event.key === "Escape" && !event.isComposing && !event.defaultPrevented) close();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  useEffect(() => startAnew(), []);
  const page = useRef<HTMLDivElement>(null);
  useSaysItPainted(page);

  return (
    <div
      ref={page}
      className={cn(
        "flex h-dvh flex-col bg-popover text-popover-foreground",
        // Windows and macOS draw an edge around a window without a frame; Linux doesn't.
        detectPlatform() === "linux" && "border",
      )}
    >
      <header
        data-window-drag
        className="flex min-h-11.5 shrink-0 items-center justify-between pr-2 pl-4"
      >
        {/* As in the shell's dialog: what the box asks goes on from it. */}
        <h2 className="text-base font-medium text-strong">{t("quickNote.title")}</h2>
        <Button variant="ghost" size="icon-sm" aria-label={t("common.close")} onClick={close}>
          <X />
        </Button>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto px-4 pt-1 pb-4">
        <Gate onAnotherLoom={reload}>
          <Fragment key={opening}>
            <QuickNote autoFocus fills />
          </Fragment>
        </Gate>
      </main>
    </div>
  );
}

/**
 * Says that the page can show, and on what background, two frames after its fonts, or
 * soon anyway: a system may paint no window that doesn't show.
 */
function useSaysItPainted(page: RefObject<HTMLElement | null>): void {
  const side = useShownSide();
  const theme = useShownTheme();
  useEffect(() => {
    let isOver = false;
    const painted = () => {
      if (isOver) return;
      isOver = true;
      host.quickNoteWindow.painted(hexOf(getComputedStyle(page.current!).backgroundColor)!);
    };
    const timer = setTimeout(painted, 500);
    void document.fonts.ready.then(() =>
      requestAnimationFrame(() => requestAnimationFrame(painted)),
    );
    return () => {
      isOver = true;
      clearTimeout(timer);
    };
  }, [page, side, theme]);
}
