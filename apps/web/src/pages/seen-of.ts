/**
 * What is seen of the page that `element` is in: the bars are over and under it. A dialog
 * cuts off what is in it too, and elsewhere there is only the window.
 */
export const seenOf = (element: Element): Pick<DOMRect, "top" | "bottom"> =>
  element.closest("[data-page-column], main, [role=dialog]")?.getBoundingClientRect() ?? {
    top: 0,
    bottom: window.innerHeight,
  };
