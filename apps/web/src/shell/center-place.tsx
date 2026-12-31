// The place in the center, over everything: for a row of a list that is read or written by
// itself, and closed again to go on in the list. The shell has it, as it has the place beside a
// page (`beside.tsx`). It is no dialog of the kit's: what is written in it has uses of its own
// for Esc, and the menus, panels and dialogs that it opens stand over it as over any page.
// What it covers is `inert` meanwhile and stays as it was. A phone has no room around it, so
// there `SidePlace` covers the page instead.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Dims } from "@loom/ui/components/dims";
import { Leaving } from "@loom/ui/components/leaving";
import { X } from "lucide-react";
import { createContext, use, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Beside } from "./side-width-store.ts";
import { closesOnEscape } from "./side-place.tsx";

export const CenterContext = createContext<HTMLElement | null>(null);

/** Marks the parts of the shell that are under it. */
export const underCenter = { "data-under-center": "" };

interface Shown {
  /** What it is, for a screen reader and on its Close. */
  of: Beside;
  /** The name of what it shows. */
  title: string;
  /** Buttons at the start of its head. */
  lead?: ReactNode;
  /** Buttons about what it shows, at the end of its head. */
  actions?: ReactNode;
  close: () => void;
  children: ReactNode;
}

/** Has a `CenterPlace` stand there. */
export function Center({ children }: { children: ReactNode }) {
  const center = use(CenterContext);
  return center && createPortal(children, center);
}

/** What a press would close first: a menu or a panel that is open over the card. */
const isUnderAnother = () => document.querySelector("[data-radix-popper-content-wrapper]") !== null;

export function CenterPlace({ of, title, lead, actions, close, children }: Shown) {
  const under = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  /** Whether the press began beside the card: one that selects words may end there. */
  const beganBeside = useRef(false);
  useLayoutEffect(() => {
    const covered = [...document.querySelectorAll<HTMLElement>("[data-under-center]")];
    for (const part of covered) part.inert = true;
    return () => {
      for (const part of covered) part.inert = false;
    };
  }, []);
  return (
    <div
      ref={under}
      className="fixed inset-0 z-40 flex animate-in items-center justify-center bg-black/30 p-8 duration-150 fade-in-0 lg:p-18"
      onPointerDown={({ target, currentTarget }) => {
        beganBeside.current = target === currentTarget && !isUnderAnother();
      }}
      onClick={({ target, currentTarget }) => {
        if (target === currentTarget && beganBeside.current) close();
      }}
    >
      <Dims of={under} />
      <Leaving of={under} />
      <section
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-label={t(`shell.${of}.name`)}
        data-side-place
        // A press on its head keeps the focus in it, for Esc.
        tabIndex={-1}
        className="flex h-full min-h-0 w-full max-w-240 animate-in flex-col overflow-hidden rounded-xl bg-background shadow-float outline-none duration-150 zoom-in-95"
        onKeyDown={closesOnEscape(close)}
      >
        <header className="flex min-h-11.5 shrink-0 items-center gap-0.5 px-2">
          {lead}
          <h2 title={title} className="flex min-w-0 flex-1 pl-1.5 text-row font-medium text-strong">
            <span className="truncate">{title}</span>
          </h2>
          {actions}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t(`shell.${of}.close`)}
            title={t("common.close")}
            onClick={close}
          >
            <X />
          </Button>
        </header>
        {children}
      </section>
    </div>
  );
}
