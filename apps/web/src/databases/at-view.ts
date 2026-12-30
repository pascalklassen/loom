// Which View of the page the person is at. A Page's text can have several of one Database,
// each with the same rows, columns and values, and what the person did in one of them
// gives the focus to something in that one.

/** Marks all of a View, for `inView` and `isInView`. */
export const viewMark = (viewId: string) => ({ "data-view-frame": viewId });

let at: Element | null = null;

/** For the element with that mark. Its menus and panels are over the page, and tell it too. */
export const tellsWhereOneIs = {
  onFocusCapture: ({ currentTarget }: { currentTarget: Element }) => void (at = currentTarget),
  onPointerDownCapture: ({ currentTarget }: { currentTarget: Element }) =>
    void (at = currentTarget),
};

/** The first such element of the View the person is at, or else of the page. */
export const inView = (selector: string): HTMLElement | null =>
  (at?.isConnected ? at.querySelector<HTMLElement>(selector) : null) ??
  document.querySelector<HTMLElement>(selector);

/** What of a row has the focus, to give it back where the row goes: a Button, its "…" or its title. */
export function partWithFocus(): string {
  const { activeElement } = document;
  const pressed = activeElement?.closest<HTMLElement>("[data-press]")?.dataset["press"];
  if (pressed) return `[data-press="${pressed}"]`;
  return activeElement?.matches("[data-row-more], [role^=menuitem]")
    ? "[data-row-more]"
    : "[data-row-title]";
}

/** Whether something stands in this View and in no other one. */
export const isInView = (element: Element, viewId: string): boolean =>
  element.closest<HTMLElement>("[data-view-frame]")?.dataset["viewFrame"] === viewId;
