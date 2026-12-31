// How a Page is drawn by its own look, on the side of the Theme that shows. What stands
// around it, and what floats over it, stays the Theme's.

import type { PageStyle } from "@loom/contract";
import { useShownSide, useShownTheme } from "@loom/ui/lib/document-theme";
import { lookInBox, pageLook, type PageLook } from "@loom/ui/lib/page-look";
import { createContext, use, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";

/** That of the Page around it, for what can't inherit it: the frame of a Custom block. */
export const LookAround = createContext<PageLook | undefined>(undefined);

/** The style itself, for what goes by more of it than its colours. */
export const StyleAround = createContext<PageStyle | undefined>(undefined);

export function InItsLook({
  style,
  children,
}: {
  style: PageStyle | undefined;
  children: ReactNode;
}) {
  const theme = useShownTheme();
  const side = useShownSide();
  const look = useMemo(() => style && pageLook(style, theme, side), [style, theme, side]);
  const inside = useRef<HTMLDivElement>(null);
  const ground = look?.style["--background"];
  // Each time, as the Page comes to scroll by itself once something is beside it.
  useLayoutEffect(() => {
    if (!ground) return;
    const place = scrollerOf(inside.current!);
    if (!place) return;
    // Below a short Page too, and beside its scrollbar.
    place.style.backgroundColor = ground;
    return () => {
      place.style.backgroundColor = "";
    };
  });
  return (
    <LookAround value={look}>
      <StyleAround value={style}>
        <div ref={inside} {...look}>
          {children}
        </div>
      </StyleAround>
    </LookAround>
  );
}

/** What is drawn by itself in a box with this look, or in none. */
export function InBox({ look, children }: { look: string | null; children: ReactNode }) {
  const around = use(LookAround);
  const own = useMemo(
    () => (around && look !== null ? lookInBox(around, { look }) : around),
    [around, look],
  );
  return <LookAround value={own}>{children}</LookAround>;
}

function scrollerOf(inside: HTMLElement): HTMLElement | null {
  let place = inside.parentElement;
  while (place && !["auto", "scroll"].includes(getComputedStyle(place).overflowY)) {
    place = place.parentElement;
  }
  return place;
}

/** On paper there is no tint: its edges would show around every sheet. */
export const lookOnPaper = ({ colour, ...others }: PageStyle): PageStyle => ({
  ...others,
  ...(colour ? { colour: { ...colour, tint: "none" } } : {}),
});
