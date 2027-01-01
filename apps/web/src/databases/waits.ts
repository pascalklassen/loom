// Which rows of a Database wait for others, and whether they move on with them
// (docs/adr/0022): the person says so in the "…" of a timeline, which draws an arrow for each.

import type { DatabaseSetup, Property, Waits } from "@loom/contract";
import { freeName, waitProperties, waitsOf } from "@loom/databases";
import { t } from "@loom/language";
import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import { orpc } from "../rpc/client.ts";
import type { TreeMenuLine } from "../shell/tree-menu.tsx";
import { aheadOf } from "./ahead.ts";
import { atOnce } from "./database-query.ts";
import { addProperty } from "./property-changes.ts";

interface Where {
  databaseId: string;
  setup: DatabaseSetup;
  /** The Dates of the View, by which rows are to move: null where these can't be set. */
  dates: NonNullable<Waits["moves"]> | null;
}

/** For the "…" of a timeline: by which Property rows wait, and whether they move along. */
export function dependencyItems(queryClient: QueryClient, where: Where): TreeMenuLine[] {
  const { databaseId, setup, dates } = where;
  const now = waitsOf(setup, databaseId);
  const set = (waits: Waits | null) => void setWaits(queryClient, databaseId, waits);
  const moves = now ? now.moves && setup.waits!.moves : dates;
  // One that takes a single row is more likely to say which one it is part of.
  const offered = waitProperties(setup, databaseId).filter(
    ({ id, single }) => !single || id === now?.by.id,
  );
  const name = freeName(t("databases.waits.name"), setup);
  const addOne = async () => {
    const made = await addProperty(queryClient, databaseId, {
      name,
      type: "pages",
      linksTo: databaseId,
      // The arrows say it already.
      view: undefined,
    });
    if (made) set({ by: made.property.id, moves });
  };
  return [
    {
      label: t("databases.waits.dependencies"),
      choices: [
        { label: t("databases.waits.noMore"), picked: !now, run: () => now && set(null) },
        ...offered.map((property) => ({
          label: property.name,
          picked: property.id === now?.by.id,
          run: () => property.id !== now?.by.id && set({ by: property.id, moves }),
        })),
        ...(offered.length === 0
          ? [{ label: t("databases.view.byNewProperty", { name }), run: () => void addOne() }]
          : []),
      ],
    },
    ...(now && (now.moves || dates)
      ? [
          {
            label: t("databases.waits.movesAlong"),
            picked: now.moves !== null,
            run: () => set({ by: now.by.id, moves: now.moves ? null : dates }),
          },
        ]
      : []),
  ];
}

async function setWaits(
  queryClient: QueryClient,
  databaseId: string,
  waits: Waits | null,
): Promise<void> {
  const setting = new MutationObserver(queryClient, orpc.database.setWaits.mutationOptions(atOnce));
  await aheadOf(
    queryClient,
    {
      databaseId,
      apply: (known) => {
        const { waits: _was, ...others } = known.setup;
        return { ...known, setup: waits ? { ...others, waits } : others };
      },
    },
    () => setting.mutate({ databaseId, waits }),
    t("databases.failed.waits"),
  );
}

/** What a timeline has to know to draw it. */
export interface Dependencies {
  by: Property;
  /** Whether a row counts as done. */
  isDone: (rowId: string) => boolean;
}
