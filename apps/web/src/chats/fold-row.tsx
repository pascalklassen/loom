// A row in a list that folds open under itself: a changed file, a changed Page.

import { Fold } from "@loom/ui/components/fold";
import { cn } from "@loom/ui/lib/class-names";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

/** The arrow of what folds open: it points down while it is open. */
export function FoldArrow({ open }: { open: boolean }) {
  return (
    <ChevronRight
      aria-hidden
      data-open={open || undefined}
      className="size-3.5 shrink-0 text-muted-foreground transition-transform data-open:rotate-90"
    />
  );
}

/** What a line folds open under itself; just opened, it comes into view. */
export function Unfolds({
  open,
  fresh,
  children,
}: {
  open: boolean;
  fresh: boolean;
  children: ReactNode;
}) {
  return (
    <Fold open={open} comesIntoView={fresh} className="w-full scroll-mt-8">
      <div className="flex w-full flex-col items-start gap-1 pt-1 pb-2">{children}</div>
    </Fold>
  );
}

/** One of a list's: a click folds what is under it open and closed. */
export function FoldRow({
  icon,
  name,
  title,
  deleted = false,
  beside,
  end,
  fold: { open, fresh, toggle },
  children,
}: {
  icon: ReactNode;
  name: string;
  /** Under the pointer, where the name isn't all. */
  title?: string;
  deleted?: boolean;
  /** Where it is, beside its name. */
  beside: ReactNode;
  /** What became of it, at the row's end. */
  end?: ReactNode;
  fold: { open: boolean; fresh: boolean; toggle: () => void };
  children: ReactNode;
}) {
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        title={title}
        className="flex min-h-8 w-full items-center gap-2 rounded-lg px-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11 [&>svg:first-child]:size-4 [&>svg:first-child]:shrink-0 [&>svg:first-child]:text-muted-foreground"
        onClick={toggle}
      >
        {icon}
        <span className={cn("truncate font-medium text-strong", deleted && "line-through")}>
          {name}
        </span>
        {beside}
        {end}
        <FoldArrow open={open} />
      </button>
      <Unfolds open={open} fresh={fresh}>
        {children}
      </Unfolds>
    </li>
  );
}
