// The place beside a page, for what goes with it while the person stays there:
// a chat, its history, or a row of a list on it. A panel at the window's right (`beside.tsx`),
// as high as the window and as wide as the person drags it. A phone has no room beside a page,
// so there it covers the page, which stays as it was under it: the page's root is `relative`,
// and what it covers is `inert`.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Leaving } from "@loom/ui/components/leaving";
import { ChevronsRight, X } from "lucide-react";
import { useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import {
  panelWidth,
  useDraggedWidth,
  usePanelWidth,
  useSideWidth,
  type Beside,
} from "./side-width-store.ts";
import { holdPage } from "./held-page.ts";
import { useWideScreen } from "./use-wide-screen.ts";
import { WidthEdge } from "./width-edge.tsx";

/** Esc closes such a place, unless something in it had a use for the key. */
export const closesOnEscape = (close: () => void) => (event: KeyboardEvent<HTMLElement>) => {
  // A menu opened from here takes its own Esc, though React passes it on.
  const own = event.target instanceof Node && event.currentTarget.contains(event.target);
  if (event.key !== "Escape" || !own || event.defaultPrevented) return;
  if (event.nativeEvent.isComposing) return;
  event.preventDefault();
  close();
};

export function SidePlace({
  of,
  title,
  lead,
  picker,
  actions,
  close,
  children,
}: {
  /** What it is, for a screen reader and on its Close. */
  of: Beside;
  /** The name of what it shows. */
  title: string;
  /** Buttons before the name. */
  lead?: ReactNode;
  /** The name as a button that changes what shows, where there is more than one. */
  picker?: ReactNode;
  /** Buttons about what it shows, at the end of its head. */
  actions?: ReactNode;
  close: () => void;
  children: ReactNode;
}) {
  const wide = useWideScreen();
  const panel = useRef<HTMLElement>(null);
  const width = usePanelWidth(of);
  const dragged = useDraggedWidth(of);
  const setWidth = useSideWidth((state) => state.setWidth);
  const closes = (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={t(`shell.${of}.close`)}
      title={t("common.close")}
      onClick={close}
    >
      {wide ? <ChevronsRight /> : <X />}
    </Button>
  );
  return (
    <aside
      ref={panel}
      aria-label={t(`shell.${of}.name`)}
      data-side-place
      style={{ "--panel-width": width } as CSSProperties}
      className="below-notice flex min-h-0 animate-in flex-col bg-background duration-200 fade-in-0 slide-in-from-right-4 max-md:absolute max-md:inset-0 md:relative md:w-(--panel-width) md:shrink-0 md:border-l"
      onKeyDown={closesOnEscape(close)}
    >
      <Leaving of={panel} to={{ transform: "translateX(1rem)" }} />
      <WidthEdge
        label={t(`shell.${of}.width`)}
        of={panel}
        width={dragged ?? panelWidth[of].first}
        range={panelWidth[of]}
        setWidth={(to) => setWidth(of, to)}
        reset={() => setWidth(of, null)}
        hold={() => panel.current && holdPage(panel.current, panelWidth[of])}
        className="absolute inset-y-0 left-0 max-md:hidden"
      />
      <header
        // As high as the top bar beside it, and on Windows a part of the window's title bar too.
        {...(wide && { "data-window-drag": "", "data-beside-head": "" })}
        className="flex min-h-11.5 shrink-0 items-center gap-0.5 pr-2 pl-4 md:pl-2"
      >
        {wide && closes}
        {lead}
        <h2
          title={picker ? undefined : title}
          className="flex min-w-0 flex-1 text-row md:pl-1.5 font-medium text-strong"
        >
          {picker ?? <span className="truncate">{title}</span>}
        </h2>
        {actions}
        {!wide && closes}
      </header>
      {children}
    </aside>
  );
}
