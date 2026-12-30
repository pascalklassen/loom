// Links that navigate, in stories of the whole app.

import type { AnyRouter } from "@tanstack/react-router";

/**
 * A `beforeEach` that lets a story leave the page it opens on, as the app does.
 * @storybook/tanstack-react stops every navigation to another route and only
 * records it (the `navigate` action). A story that sets
 * `parameters.followLinks` (`appAt` does) goes there instead.
 */
export function followLinks(context: { parameters: { followLinks?: boolean } }) {
  if (!context.parameters.followLinks) return;
  const router = (context as unknown as { tanstackRouter?: AnyRouter }).tanstackRouter;
  if (!router) return;
  const navigate = router.navigate;
  router.navigate = ((options: object) =>
    navigate({ ...options, ignoreBlocker: true })) as typeof navigate;
  return () => {
    router.navigate = navigate;
  };
}
