// The whole app at an address, for stories: the route tree in the framework's
// story router, started from a seeded cache.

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
    if (!(route.options as { path?: string }).path) continue;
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
 * Parameters that put a story at `address` ("/projects/loom?tab=settings"), as
 * if the person had typed it.
 *
 * The framework (@storybook/tanstack-react 11.0.2) renders the story in place
 * of one route's component. Given only the root, it picks the route whose path
 * equals `path` exactly, and when none does (a `$param` route without `params`,
 * or `/`, where the pathless `_workbench` ties with its index), it replaces
 * `_workbench` itself and the workbench never shows. So this binds the story to
 * the route the address lands on: an index route under the workbench renders
 * nothing, so the story's own render never shows there. Its links navigate
 * (`followLinks`), and a story seeds its cache in `beforeEach` (`seeded`).
 */
export function appAt(address: string) {
  const url = new URL(address, "http://loom.invalid");
  const { route, params } = routeAt(url.pathname);
  const query = Object.fromEntries(url.searchParams);
  return {
    parameters: {
      followLinks: true,
      tanstack: {
        router: {
          route,
          path: pathOf(route) as "/",
          params,
          ...(Object.keys(query).length > 0 ? { query } : {}),
        },
      },
    },
  };
}

/**
 * A `beforeEach` that changes the story's cache before anything renders. The
 * router loads (and route loaders read the cache) before any decorator runs,
 * so seeding the cache in a decorator is too late for a route's loader.
 */
export function seeded(seed: (queryClient: QueryClient) => void) {
  return ({ loaded }: { loaded: Record<string, unknown> }) => {
    seed(loaded.queryClient as QueryClient);
  };
}
