// Links that navigate, in stories of the whole app.

import type { AnyRouter } from "@tanstack/react-router";

/**
 * A `beforeEach` that makes a story's links navigate its router, as the app's
 * do. @storybook/tanstack-react mocks `Link`: a click only records the
 * navigation (the `navigate` action) and goes nowhere. A story that sets
 * `parameters.followLinks` (`appAt` does) follows the link's href instead.
 */
export function followLinks(context: {
  parameters: { followLinks?: boolean };
  canvasElement: HTMLElement;
}) {
  if (!context.parameters.followLinks) return;
  const router = (context as unknown as { tanstackRouter?: AnyRouter }).tanstackRouter;
  const document = context.canvasElement.ownerDocument;
  const onClick = (event: MouseEvent) => {
    // Only the clicks the mock stopped: a plain left click on an address inside the app.
    if (!event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = (event.target as Element | null)?.closest?.("a[href]");
    const href = anchor?.getAttribute("href");
    if (!router || !href?.startsWith("/")) return;
    // Once the click is over: the test's click is a synchronous `act`, and React
    // logs an error when a page that still loads suspends inside one.
    queueMicrotask(() => router.history.push(href));
  };
  document.addEventListener("click", onClick);
  return () => document.removeEventListener("click", onClick);
}
