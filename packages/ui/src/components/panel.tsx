// A small panel at what opened it, with a head and Close: setting something up, or
// changing it. On a phone it is a sheet at the bottom edge. It can go on to a second
// step in its place, with the way back. Loom uses it for a Database's Properties and
// a row's values (apps/web/src/databases).

import { t } from "@loom/language";
import * as React from "react";
import { cva } from "class-variance-authority";
import { ArrowLeft, X } from "lucide-react";
import { Dialog as SheetPrimitive } from "radix-ui";
import { Button } from "@loom/ui/components/button";
import { Dims } from "@loom/ui/components/dims";
import { Leaving, OpenContext } from "@loom/ui/components/leaving";
import { Popover, PopoverAnchor, PopoverContent } from "@loom/ui/components/popover";
import { cn } from "@loom/ui/lib/class-names";

/**
 * Under Tailwind's `md`, as the whole frame is a phone's (docs/STYLEGUIDE.md). A small
 * window of the desktop app is no phone, however narrow (`computer:` in globals.css).
 */
const onAPhone = () =>
  matchMedia("(width < 48rem)").matches &&
  !document.documentElement.hasAttribute("data-small-window");

const panelVariants = cva("overflow-y-auto overscroll-contain text-row", {
  variants: {
    kind: {
      // A Property's name, type and setup.
      setup: "gap-2.5 p-3",
      // The same for a Formula, whose line needs more room.
      formula: "gap-2.5 p-3",
      // A View's filter or sorting (apps/web/src/databases): a few lines to pick in.
      lines: "gap-2 p-3",
      // One value: no head but on a phone, as what it is about stands beside it.
      value: "gap-1.5 p-2",
    },
    wide: { true: "", false: "" },
  },
  compoundVariants: [
    { kind: "setup", wide: true, className: "w-76" },
    { kind: "formula", wide: true, className: "w-108" },
    { kind: "lines", wide: true, className: "w-100" },
    { kind: "value", wide: true, className: "w-75" },
    // As a sheet it has a head, which stands as it does in every other.
    { kind: "value", wide: false, className: "p-3" },
  ],
});

interface PanelProps {
  open: boolean;
  /** What opened it: it stands there, and gives it the focus back. */
  anchor: HTMLElement | null;
  /** What its head says. */
  title: string;
  /** What it is, for a screen reader, where the head alone doesn't say. */
  label?: string;
  kind?: "setup" | "formula" | "lines" | "value";
  /** Where it stands at its anchor. It turns round where it doesn't fit. */
  side?: "bottom" | "right";
  /** The way back to the step before, which Esc takes too. */
  back?: { label: string; go: (by: "esc" | "leaving") => void } | undefined;
  /**
   * It is asked to close, by Esc or by leaving it: its Close, or a press beside it.
   * Leaving, by the way back too, takes the focus out of its field first, so what was typed can be kept.
   * It stays open until `open` says otherwise.
   */
  onClose: (by: "esc" | "leaving") => void;
  /**
   * Tab goes on to something outside, instead of round in the panel. In what has
   * `data-tabs-within` it goes round all the same.
   */
  onTab?: (by: 1 | -1) => void;
  /**
   * Its field that takes the focus by itself, for one that opens over another panel: that
   * one keeps the focus until it knows of this one, so `autoFocus` alone is lost.
   */
  field?: React.RefObject<HTMLElement | null> | undefined;
  children: React.ReactNode;
}

function Panel({ open, ...props }: PanelProps) {
  return open ? <OpenPanel {...props} /> : null;
}

function OpenPanel({
  anchor,
  title,
  label = title,
  kind = "setup",
  side = "bottom",
  back,
  onClose,
  onTab,
  field,
  children,
}: Omit<PanelProps, "open">) {
  // Decided once: a window that grows or shrinks doesn't take what was typed.
  const [sheet] = React.useState(onAPhone);
  const frame = React.useRef<HTMLDivElement>(null);
  const under = React.useRef<HTMLDivElement>(null);
  const at = React.useMemo(() => ({ current: anchor! }), [anchor]);

  // Another step may have taken what had the focus with it.
  React.useEffect(() => {
    if (document.activeElement === document.body) frame.current?.focus({ preventScroll: true });
  });

  const leave = (go: (by: "leaving") => void) => {
    const writing = document.activeElement;
    if (writing instanceof HTMLElement && frame.current?.contains(writing)) writing.blur();
    go("leaving");
  };
  const shared = {
    ref: frame,
    "data-slot": "panel",
    "aria-label": label,
    // A field in it takes the focus by itself (`autoFocus`); else it is the panel's.
    onOpenAutoFocus: (event: Event) => {
      event.preventDefault();
      if (!frame.current?.contains(document.activeElement)) {
        (field?.current ?? frame.current)?.focus({ preventScroll: true });
      }
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      // What it led to, a new column say, may have taken the focus on. A panel it stood over
      // took it only so that it isn't lost.
      const now = document.activeElement;
      const isPanel = now?.matches("[data-slot=panel]") && now.contains(anchor);
      if (now === document.body || isPanel) anchor?.focus({ preventScroll: true });
    },
    onEscapeKeyDown: (event: Event) => {
      event.preventDefault();
      if (back) back.go("esc");
      else onClose("esc");
    },
    onPointerDownOutside: (event: Event) => {
      // A toast is about what was done, and is over everything.
      if (event.target instanceof Element && event.target.closest("[data-sonner-toaster]")) return;
      leave(onClose);
    },
    onKeyDown: (event: React.KeyboardEvent) => {
      if (!onTab || event.key !== "Tab" || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest("[data-tabs-within]")) return;
      event.preventDefault();
      onTab(event.shiftKey ? -1 : 1);
    },
  };
  const inside = (
    <>
      {(kind !== "value" || sheet) && (
        <div className="sticky -top-3 z-10 -mx-1 -mt-1.5 -mb-1 flex min-h-7 shrink-0 items-center gap-1 bg-popover text-xs text-muted-foreground">
          {back && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={back.label}
              onClick={() => leave(back.go)}
            >
              <ArrowLeft />
            </Button>
          )}
          {/* It starts where what is under it does. */}
          <span className={cn("min-w-0 flex-1 truncate pl-1", kind === "lines" && "pl-2")}>
            {title}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("ui.closeNamed", { title })}
            onClick={() => leave(onClose)}
          >
            <X />
          </Button>
        </div>
      )}
      {children}
    </>
  );

  if (sheet) {
    return (
      <OpenContext value={undefined}>
        <SheetPrimitive.Root open>
          <SheetPrimitive.Portal>
            {/* Without a blur: what is set up shows on the page over it. */}
            <SheetPrimitive.Overlay
              ref={under}
              className="fixed inset-0 z-50 bg-black/20 animate-in duration-150 fade-in-0"
            >
              <Dims of={under} />
              <Leaving of={under} />
            </SheetPrimitive.Overlay>
            <SheetPrimitive.Content
              {...shared}
              // Toasts stand over it, not on it (components/sonner.tsx).
              data-sheet=""
              aria-describedby={undefined}
              className={cn(
                panelVariants({ kind, wide: false }),
                "fixed inset-x-2 bottom-2 z-50 flex max-h-[calc(100dvh-4rem)] flex-col rounded-xl bg-popover text-popover-foreground shadow-float outline-none animate-in duration-150 slide-in-from-bottom-4",
              )}
            >
              <SheetPrimitive.Title className="sr-only">{label}</SheetPrimitive.Title>
              {inside}
              <Leaving of={frame} to={{ transform: "translateY(1rem)" }} />
            </SheetPrimitive.Content>
          </SheetPrimitive.Portal>
        </SheetPrimitive.Root>
      </OpenContext>
    );
  }
  return (
    // Modal, so the press that closes it doesn't open the row under it, and the page
    // stays where the panel stands at it.
    <Popover open modal>
      <PopoverAnchor virtualRef={at} />
      <PopoverContent
        {...shared}
        side={side}
        sideOffset={4}
        className={panelVariants({ kind, wide: true })}
      >
        {inside}
      </PopoverContent>
    </Popover>
  );
}

export { Panel, type PanelProps };
