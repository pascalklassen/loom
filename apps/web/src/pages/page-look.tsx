// How a Page is drawn by its own look, on the side of the Theme that shows. What stands
// around it, and what floats over it, stays the Theme's.

import type { CardColour, PageStyle } from "@loom/contract";
import { useShownSide, useShownTheme } from "@loom/ui/lib/document-theme";
import { cardStyle, insideRules, lookInBox, pageLook, type PageLook } from "@loom/ui/lib/page-look";
import {
  createContext,
  use,
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { OnPaper } from "../databases/shown-rows.ts";

/** That of the Page around it, for what can't inherit it: the frame of a Custom block. */
export const LookAround = createContext<PageLook | undefined>(undefined);

/** The style itself, for what goes by more of it than its colours. */
export const StyleAround = createContext<PageStyle | undefined>(undefined);

/** What the element around a Page has for its look. */
export function lookOn(look: PageLook | undefined, id: string) {
  if (!look) return {};
  const { inside: _inside, ...attributes } = look;
  return { ...attributes, "data-look": id };
}

/** How the boxes of the Page in the element with `id` look in each other. */
export const BoxesInBoxes = ({ look, id }: { look: PageLook | undefined; id: string }) =>
  look?.inside && <style>{insideRules(look.inside, id)}</style>;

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
  const id = useId();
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
        <div ref={inside} {...lookOn(look, id)}>
          <BoxesInBoxes look={look} id={id} />
          {children}
        </div>
      </StyleAround>
    </LookAround>
  );
}

/** A box in the text that has colours of its own: blocks with a look, or a card. */
export type ColouredBox = { look: string } | { card: CardColour };

/** What is drawn by itself in these boxes, the outermost first, or in none. */
export function InBoxes({
  boxes,
  children,
}: {
  boxes: readonly ColouredBox[];
  children: ReactNode;
}) {
  const around = use(LookAround);
  const styleOf = useCardStyle();
  const own = useMemo(
    () =>
      boxes.reduce<PageLook | undefined>((look, box) => {
        if ("look" in box) return look && lookInBox(look, box);
        return { "data-look": "", ...look, style: { ...look?.style, ...styleOf(box.card) } };
      }, around),
    [around, boxes, styleOf],
  );
  return <LookAround value={own}>{children}</LookAround>;
}

/** Works out what a card of a colour is drawn with here. */
export function useCardStyle(): (colour: CardColour) => PageLook["style"] {
  const page = use(StyleAround);
  const theme = useShownTheme();
  const shown = useShownSide();
  const side = use(OnPaper) ? "light" : shown;
  return useCallback((colour) => cardStyle(colour, page ?? {}, theme, side), [page, theme, side]);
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
