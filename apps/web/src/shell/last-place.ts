// The page the person was at last, on this device: where Loom opens (`/`).

import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

/** Its place in localStorage. */
export const lastPlaceKey = "loom.last-place";

/** Keeps the address of each page that shows; one that names nothing isn't kept. */
export function useRememberPlace(): void {
  const router = useRouter();
  useEffect(() => {
    const remember = () => {
      const { location, matches } = router.state;
      if (location.pathname === "/") return;
      // An unknown address matches its nearest route; the router marks it with this alone.
      // oxlint-disable-next-line no-underscore-dangle
      if (matches.some((match) => match.status !== "success" || match._notFound)) return;
      localStorage.setItem(lastPlaceKey, location.href);
    };
    remember();
    return router.subscribe("onResolved", remember);
  }, [router]);
}

/** The address kept, or null when there is none, or its Project or Workspace has gone since. */
export function lastPlace(
  projects: readonly { id: string }[],
  workspaces: readonly { id: string }[],
): string | null {
  const href = localStorage.getItem(lastPlaceKey);
  const [, projectId, workspaceId] =
    /^\/projects\/([^/?#]+)(?:\/workspaces\/([^/?#]+))?/.exec(href ?? "") ?? [];
  return known(projects, projectId) && known(workspaces, workspaceId) ? href : null;
}

/** Whether the thing an address names, if it names one, is still among `things`. */
function known(things: readonly { id: string }[], id: string | undefined): boolean {
  return id === undefined || things.some((thing) => encodeURIComponent(thing.id) === id);
}
