// The whole app at an address, for stories: the route tree in the framework's
// story router, started from a seeded cache.

import { within } from "storybook/test";
import type { QueryClient } from "@tanstack/react-query";
import { joinPaths, type AnyRoute } from "@tanstack/react-router";
import { routeTree } from "../src/routeTree.gen.ts";

/** A route's path from the root, as @storybook/tanstack-react computes it ("/projects/$projectId/"). */
function pathOf(route: AnyRoute): string {
  const segments: string[] = [];
  for (let at: AnyRoute | undefined = route; at; at = at.options.getParentRoute?.()) {
    const path = (at.options as { path?: string }).path;
    if (path && path !== "/") segments.unshift(path);
  }
  return joinPaths(["/", ...segments]);
}

function routesOf(route: AnyRoute): AnyRoute[] {
  const children = Object.values((route.children ?? {}) as Record<string, AnyRoute>);
  return [route, ...children.flatMap(routesOf)];
}

/** The route an address lands on, with its params, the most literal route first. */
function routeAt(pathname: string) {
  const parts = pathname.split("/").filter(Boolean);
  let best: { route: AnyRoute; params: Record<string, string>; literal: number } | undefined;
  for (const route of routesOf(routeTree)) {
    // A route with others under it is what they share; the address lands on one of them.
    if (!(route.options as { path?: string }).path || route.children) continue;
    const pattern = pathOf(route).split("/").filter(Boolean);
    if (pattern.length !== parts.length) continue;
    const params: Record<string, string> = {};
    let literal = 0;
    const matches = pattern.every((segment, i) => {
      const part = parts[i] as string;
      if (segment.startsWith("$")) params[segment.slice(1)] = decodeURIComponent(part);
      else literal += 1;
      return segment.startsWith("$") || segment === part;
    });
    if (matches && (!best || literal > best.literal)) best = { route, params, literal };
  }
  if (!best) throw new Error(`No route in the app matches ${pathname}`);
  return best;
}

/**
 * Parameters that put a story at `address` ("/projects/loom/code?panel=files"),
 * as if the person had typed it.
 *
 * The framework (@storybook/tanstack-react 11.0.2) renders the story in place
 * of one route's component, the one it is bound to. This binds it to the route
 * the address lands on, and overrides that route with its own component, which
 * the framework then leaves alone: the page itself shows, in the shell. Its
 * links navigate (`followLinks`), and a story seeds its cache in `beforeEach`
 * (`seeded`).
 */
export function appAt(address: string) {
  const url = new URL(address, "http://loom.invalid");
  const { route, params } = routeAt(url.pathname);
  const page = route.options.component as { preload?: () => Promise<void> } | undefined;
  const query = Object.fromEntries(url.searchParams);
  return {
    // Its page's own chunk is there from the first paint, so a story's first look is the page.
    loaders: [async () => void (await page?.preload?.())],
    parameters: {
      followLinks: true,
      tanstack: {
        router: {
          route,
          path: pathOf(route) as "/",
          params,
          routeOverrides: { [route.id]: { component: route.options.component } },
          ...(Object.keys(query).length > 0 ? { query } : {}),
        },
      },
    },
  };
}

/**
 * A `beforeEach` that changes the story's cache before anything renders. The
 * router loads (and route loaders read the cache) before any decorator runs,
 * so seeding the cache in a decorator is too late for a route's loader. What the
 * seed returns undoes it once the story is done.
 */
export function seeded(seed: (queryClient: QueryClient) => unknown) {
  return ({ loaded }: { loaded: Record<string, unknown> }) => {
    const undo = seed(loaded.queryClient as QueryClient);
    // An arrow that only sets a query returns what it set.
    return typeof undo === "function" ? (undo as () => void) : undefined;
  };
}

/** The "…" of the page that shows, in the top bar's corner. Each row of the sidebar has one too. */
export async function cornerMore(canvas: ReturnType<typeof within>): Promise<HTMLElement> {
  const [topBar] = await canvas.findAllByRole("banner");
  return within(topBar!).findByRole("button", { name: /^More for/ });
}
