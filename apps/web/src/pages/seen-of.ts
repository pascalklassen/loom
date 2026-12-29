/** What is seen of the page that `element` is in: the bars are over and under it. */
export const seenOf = (element: Element): DOMRect =>
  element.closest("[data-page-column], main")!.getBoundingClientRect();
