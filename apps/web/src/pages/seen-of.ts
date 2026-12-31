/**
 * What is seen of the page that `element` is in: the bars are over and under it. A dialog
 * cuts off what is in it too, and elsewhere there is only the window.
 */
export const seenOf = (element: Element): Pick<DOMRect, "top" | "bottom"> =>
  element.closest("[data-page-column], main, [role=dialog]")?.getBoundingClientRect() ?? {
    top: 0,
    bottom: window.innerHeight,
  };

/**
 * How far the caret keeps from the edges of the Page, for its editor. What lies over the
 * Page's right part (`with-side.tsx`) counts as an edge, asked for when it is needed.
 */
export const clearOf = (within: () => Element | null, room: number) => ({
  top: room,
  bottom: room,
  left: room,
  get right() {
    const column = within()?.closest("[data-page-column]");
    const over = column?.closest("main")?.querySelector("[data-floats]");
    // In a row beside its list nothing lies over that itself.
    if (!column || !over || over.contains(column)) return room;
    return room + column.getBoundingClientRect().right - over.getBoundingClientRect().left;
  },
});
