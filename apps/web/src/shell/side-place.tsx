// The place beside a page, for what goes with it while the person stays there:
// the chat Ask Claude opens beside the code, or a row of the list on it. A card at the page's right, as wide as the
// person drags it. Over a Page the chat floats, so the Page stays as it was laid out
// (`pages/with-side.tsx`). A phone has no room beside a page, so there
// it covers the page, which stays as it was under it: the page's root is
// `relative`, and what it covers is `inert`. Elsewhere it is `relative` itself, so its
// edge shows over a positioned page.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Leaving } from "@loom/ui/components/leaving";
import { X } from "lucide-react";
import { cn } from "@loom/ui/lib/class-names";
import { useRef, type CSSProperties, type ReactNode } from "react";
import {
  cardWidth,
  useCardWidth,
  useDraggedWidth,
  useSideWidth,
  type Beside,
} from "./side-width-store.ts";
import { WidthEdge } from "./width-edge.tsx";

export function SidePlace({
  of,
  title,
  picker,
  actions,
  floats = false,
  close,
  children,
}: {
  /** What it is, for a screen reader and on its Close. */
  of: Beside;
  /** The name of what it shows. */
  title: string;
  /** The name as a button that changes what shows, where there is more than one. */
  picker?: ReactNode;
  /** Buttons about what it shows, before Close. */
  actions?: ReactNode;
  /** It lies over the page's right part instead of taking its room. */
  floats?: boolean;
  close: () => void;
  children: ReactNode;
}) {
  const card = useRef<HTMLElement>(null);
  const width = useCardWidth(of, floats);
  const dragged = useDraggedWidth(of);
  const setWidth = useSideWidth((state) => state.setWidth);
  return (
    <aside
      ref={card}
      aria-label={t(`shell.${of}.name`)}
      data-side-place
      data-floats={floats || undefined}
      style={{ "--card-width": width } as CSSProperties}
      className={cn(
        "below-notice flex min-h-0 animate-in flex-col bg-background duration-200 fade-in-0 slide-in-from-right-4 max-md:absolute max-md:inset-0 md:w-(--card-width) md:rounded-xl",
        floats
          ? "md:absolute md:top-1 md:right-3 md:bottom-3 md:z-10 md:shadow-float"
          : "md:relative md:mt-1 md:mr-3 md:mb-3 md:ml-1 md:shrink-0 md:shadow-card",
      )}
      onKeyDown={(event) => {
        // A menu opened from here takes its own Esc, though React passes it on.
        const own = event.target instanceof Node && event.currentTarget.contains(event.target);
        if (event.key !== "Escape" || !own || event.defaultPrevented) return;
        if (event.nativeEvent.isComposing) return;
        event.preventDefault();
        close();
      }}
    >
      <Leaving of={card} to={{ transform: "translateX(1rem)" }} />
      <WidthEdge
        label={t(`shell.${of}.width`)}
        of={card}
        width={dragged ?? cardWidth[of].first}
        range={cardWidth[of]}
        setWidth={(to) => setWidth(of, to)}
        reset={() => setWidth(of, null)}
        // Along the straight part of the card's edge.
        className="absolute inset-y-4 left-0 max-md:hidden"
      />
      <header className="flex min-h-11 shrink-0 items-center gap-0.5 pr-2 pl-4">
        <h2
          title={picker ? undefined : title}
          className="flex min-w-0 flex-1 text-row font-medium text-strong"
        >
          {picker ?? <span className="truncate">{title}</span>}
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
    </aside>
  );
}
