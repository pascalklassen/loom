// A row in a list that folds open under itself: a changed file, a changed Page.

import { cn } from "@loom/ui/lib/class-names";
import { ChevronRight } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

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

/** What a line folded open under itself; just opened, it comes into view. */
export function Unfolded({ fresh, children }: { fresh: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (fresh) ref.current?.scrollIntoView({ block: "nearest" });
  }, [fresh]);
  return (
    <div ref={ref} className="flex w-full flex-col items-start gap-1 pt-1 pb-2">
      {children}
    </div>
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
  autoFocus = false,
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
  autoFocus?: boolean;
  children: ReactNode;
}) {
  // Only as it appears: a row scrolled back to takes no focus.
  const [focused] = useState(autoFocus);
  return (
    <li>
      <button
        type="button"
        autoFocus={focused}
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
      {open && <Unfolded fresh={fresh}>{children}</Unfolded>}
    </li>
  );
}
