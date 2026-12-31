// The bar that floats at the foot of a table or a list while rows or cells of it are
// picked: how many, and what is done with them.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { X } from "lucide-react";
import { useImperativeHandle, useRef, type ComponentProps, type ReactNode } from "react";
import { useViewWidths } from "./use-room.ts";

export function FloatingBar({
  label,
  count,
  clear,
  children,
  ref,
  ...props
}: Pick<ComponentProps<"div">, "ref" | "onMouseDown"> & {
  label: string;
  /** "3 rows selected" */
  count: string;
  clear: () => void;
  children: ReactNode;
}) {
  const own = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => own.current!, []);
  useViewWidths(own);
  return (
    <div
      {...props}
      ref={own}
      role="group"
      data-selection-bar=""
      tabIndex={-1}
      aria-label={label}
      className="outline-none sticky bottom-4 left-0 z-30 mt-4 flex w-fit max-w-[min(100%,var(--view-seen,100%))] flex-wrap items-center gap-0.5 rounded-xl bg-popover p-1 text-row text-popover-foreground shadow-float animate-in duration-150 fade-in-0 slide-in-from-bottom-2"
    >
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t("databases.selected.none")}
        title={t("databases.selected.none")}
        onClick={clear}
      >
        <X />
      </Button>
      <span role="status" className="px-1 font-medium whitespace-nowrap text-strong tabular-nums">
        {count}
      </span>
      {children}
    </div>
  );
}

/** Between how many there are and what is done with them. */
export const BarLine = () => <span aria-hidden className="mx-1 h-4 w-px bg-border max-sm:hidden" />;
