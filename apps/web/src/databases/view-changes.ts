// What the person changes about a Database's Views: they come, get another name or
// place, ask for other rows and go. Each shows at once and is kept at once.

import type { DatabaseSnapshot, View, ViewColumn, ViewLayout, ViewPatch } from "@loom/contract";
import { viewPlaced, withColumn, type ColumnsOf } from "@loom/databases";
import { t } from "@loom/language";
import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import { sayWithReason } from "../failure.ts";
import { orpc } from "../rpc/client.ts";
import { aheadOf, atOnce, change, did } from "./database-query.ts";
import { rememberChanges } from "./ways-back.ts";

/**
 * What changes in a View, by one press. Of its columns that is one, whatever another
 * device does with the others at the same time.
 */
export type ViewChange = Omit<ViewPatch, "shown" | "widths" | "wrapped"> & { column?: ViewColumn };

/** The settings a change gives: of a View's columns, which change one at a time, those that are others then. */
export function patchOf(now: ColumnsOf, { column, ...patch }: ViewChange): ViewPatch {
  if (!column) return patch;
  const { shown, widths, wrapped, totals } = withColumn(now, column);
  return {
    ...patch,
    ...(shown === now.shown ? {} : { shown }),
    ...(widths === now.widths ? {} : { widths }),
    ...(wrapped === now.wrapped ? {} : { wrapped }),
    ...(totals === now.totals ? {} : { totals }),
  };
}

/**
 * A View and the way to change what it asks and shows, wherever it is kept: with its
 * Database, or in a Page's text.
 */
export interface ViewHandle {
  view: View;
  change: (what: ViewChange) => void;
}

const withViews = (
  known: DatabaseSnapshot,
  next: (views: readonly View[]) => View[],
): DatabaseSnapshot => ({
  ...known,
  setup: { ...known.setup, views: next(known.setup.views) },
});

/** Adds a table or a board after the others, with every Property. Null when that failed, which it says. */
export async function addView(
  queryClient: QueryClient,
  databaseId: string,
  layout: ViewLayout,
): Promise<View | null> {
  const adding = new MutationObserver(queryClient, orpc.database.addView.mutationOptions(atOnce));
  let view: View;
  const call = adding.mutate({ databaseId, layout });
  rememberChanges(queryClient, databaseId, call);
  try {
    ({ view } = await call);
  } catch (error) {
    sayWithReason(t("databases.failed.addView"), error);
    return null;
  }
  // The server's own word of it may have come first.
  change(queryClient, databaseId, (known) =>
    withViews(known, (views) =>
      views.some(({ id }) => id === view.id) ? [...views] : [...views, view],
    ),
  );
  return view;
}

/** Another name, a place in front of another one (null for last), or what it asks and shows. */
export async function changeView(
  queryClient: QueryClient,
  databaseId: string,
  view: View,
  to: ViewChange & { name?: string; before?: string | null },
): Promise<void> {
  const changing = new MutationObserver(
    queryClient,
    orpc.database.changeView.mutationOptions(atOnce),
  );
  const { before, column, ...others } = to;
  await aheadOf(
    queryClient,
    {
      databaseId,
      apply: (known) => {
        const positions =
          before === undefined ? new Map() : viewPlaced(known.setup, view.id, before);
        return withViews(known, (views) =>
          views.map((each) => ({
            ...each,
            ...(each.id === view.id ? others : {}),
            ...(each.id === view.id && column ? withColumn(each, column) : {}),
            position: positions.get(each.id) ?? each.position,
          })),
        );
      },
    },
    () => changing.mutate({ databaseId, viewId: view.id, ...to }),
    failedTo(view, to),
  );
}

const failedTo = ({ name }: View, to: { name?: string; before?: string | null }) =>
  to.name !== undefined
    ? t("databases.failed.rename", { name })
    : to.before === undefined
      ? t("databases.failed.change", { name })
      : t("databases.failed.move", { name });

/** Deletes a View; a line says so and offers Undo. The rows stay as they are. */
export async function removeView(
  queryClient: QueryClient,
  databaseId: string,
  view: View,
): Promise<void> {
  const removing = new MutationObserver(
    queryClient,
    orpc.database.removeView.mutationOptions(atOnce),
  );
  const answer = await aheadOf(
    queryClient,
    {
      databaseId,
      // The others may have gone in another window meanwhile; then the server keeps this one.
      apply: (known) =>
        withViews(known, (views) =>
          views.length === 1 ? [...views] : views.filter(({ id }) => id !== view.id),
        ),
    },
    () => removing.mutate({ databaseId, viewId: view.id }),
    t("databases.failed.delete", { name: view.name }),
  );
  if (answer) did(queryClient, t("databases.done.deleted", { name: view.name }), answer.changes);
}
