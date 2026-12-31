// A View as a dashboard: other Views of its Database side by side. It names them and no
// more, so each is one and the same View there and on its own.

import type { DatabaseSetup, View, ViewTile } from "@loom/contract";
import { viewsOf } from "./views.ts";

type Views = Pick<DatabaseSetup, "views">;

/** Those a dashboard can show: a dashboard shows none, or one could end up inside itself. */
export const viewsForTiles = (setup: Views): View[] =>
  viewsOf(setup).filter(({ layout }) => layout !== "dashboard");

/** The Views on a dashboard, in its order, without those that are gone or a dashboard by now. */
export function tilesOf(
  { views }: Views,
  { tiles }: Pick<View, "tiles">,
): { tile: ViewTile; view: View }[] {
  return tiles.flatMap((tile) => {
    const view = views.find(({ id }) => id === tile.view);
    return view && view.layout !== "dashboard" ? { tile, view } : [];
  });
}
