// A Formula that worked and doesn't any more: the sign at its name wherever that shows,
// why, and the way back. What it reads comes out of the Trash, or gets the type again
// that the line worked with, which the server knows for as long as single changes are kept.

import type { PropertyFit, PropertyType, TypeBefore } from "@loom/contract";
import { typeNames } from "@loom/databases";
import { useQueries, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { useState } from "react";
import { orpc } from "../rpc/client.ts";
import { restore, useRestoring } from "../trash/deleting.ts";
import { useTrash } from "../trash/trash-query.ts";
import { entryTitle } from "../trash/trash-words.ts";
import type { OpenDatabase } from "./database-query.ts";
import { changeType } from "./property-changes.ts";

/** Why a Formula doesn't work any more, and what would put it right; neither for one that is gone for good. */
export interface Broken {
  why: string;
  /** What is in the Trash, and what it is called. */
  gone?: { id: string; name: string };
  /** What has another type. */
  changed?: TypeBefore;
}

/** Asked again whenever the reason is another one. */
export const typeBeforeQuery = (databaseId: string, propertyId: string, message: string) => {
  const input = { databaseId, propertyId };
  return {
    ...orpc.database.typeBefore.queryOptions({ input }),
    queryKey: [...orpc.database.typeBefore.queryKey({ input }), message],
  };
};

/** Which of a Database's Formulas don't work any more, by their ids. */
export function useBroken(
  databaseId: string,
  { setup, formulas }: Pick<OpenDatabase, "setup" | "formulas">,
): ReadonlyMap<string, Broken> {
  const trash = useTrash();
  const broken = setup.properties.flatMap(({ id, type, deleted }) => {
    const { problem } = type === "formula" && !deleted ? formulas.of(id) : {};
    return problem ? [{ id, problem }] : [];
  });
  const before = useQueries({
    queries: broken.map(({ id, problem }) => ({
      ...typeBeforeQuery(databaseId, id, problem.message),
      enabled: !problem.deleted,
    })),
  });
  return new Map(
    broken.map(({ id, problem }, index): [string, Broken] => {
      const { message, deleted, broken: atFault } = problem;
      if (deleted) {
        const goneId = deleted.property ?? deleted.database;
        const entry = trash?.find((each) => each.id === goneId);
        const name = entry && entryTitle(entry);
        const known = setup.properties.find((each) => each.id === goneId)?.name;
        return [id, { why: message, gone: { id: goneId, name: name ?? known ?? "it" } }];
      }
      const changed = before[index]?.data;
      if (!changed) return [id, { why: message }];
      const { name, type } = changed.property;
      const reason = `${name} is ${oneOf(type)} now.`;
      const of = setup.properties.find((each) => each.id === atFault)?.name;
      return [id, { why: of ? `${of} doesn't work: ${reason}` : reason, changed }];
    }),
  );
}

/** "a Number"; Tags are several. */
const oneOf = (type: PropertyType) => (type === "tags" ? "" : "a ") + typeNames[type];

/** What takes a broken Formula back to working: what a button for it says, and does. */
export interface WayBack {
  label: string;
  /** It is on its way. */
  waiting: boolean;
  /** Answers with what doesn't fit, where that has to be asked first. */
  go: (emptying?: number) => Promise<PropertyFit | null>;
}

/** None where nothing would bring it back but another line. */
export function useWayBack(broken: Broken | undefined): WayBack | undefined {
  const queryClient = useQueryClient();
  const { gone, changed } = broken ?? {};
  const restoring = useRestoring(gone?.id ?? "");
  const [changing, setChanging] = useState(false);
  if (gone) {
    return {
      label: `Restore ${gone.name}`,
      waiting: restoring,
      go: async () => {
        await restore(queryClient, gone.id);
        return null;
      },
    };
  }
  if (!changed) return undefined;
  return {
    label: `Make ${changed.property.name} ${oneOf(changed.was)} again`,
    waiting: changing,
    go: async (emptying = 0) => {
      setChanging(true);
      const asks = await giveBack(queryClient, changed, emptying);
      setChanging(false);
      return asks;
    },
  };
}

const giveBack = (
  queryClient: QueryClient,
  { databaseId, property, was }: TypeBefore,
  emptying: number,
) => changeType(queryClient, databaseId, property, { type: was, emptying, again: true });

/** Beside a Formula's name: it doesn't work, and why. */
export function BrokenSign({ broken }: { broken: Broken | undefined }) {
  return (
    broken && (
      <span title={broken.why} className="flex shrink-0">
        <TriangleAlert
          role="img"
          aria-label={broken.why}
          className="size-3.5 text-needs-you-foreground"
        />
      </span>
    )
  );
}

/** Where no name of a column shows: each of a View's Formulas that doesn't work, with why. */
export function BrokenLines({
  properties,
  broken,
  open,
}: {
  /** Those the View shows. */
  properties: OpenDatabase["setup"]["properties"];
  broken: ReadonlyMap<string, Broken>;
  open: (property: OpenDatabase["setup"]["properties"][number], at: HTMLElement) => void;
}) {
  const shown = properties.filter(({ id }) => broken.has(id));
  if (shown.length === 0) return null;
  return (
    <ul aria-label="Formulas that don't work" className="flex flex-col pb-1.5">
      {shown.map((property) => (
        <li key={property.id}>
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={(event) => open(property, event.currentTarget)}
            className="-ml-2 flex min-h-row max-w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-row outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <TriangleAlert
              aria-hidden
              className="mt-0.75 size-3.5 shrink-0 text-needs-you-foreground"
            />
            <span className="min-w-0 wrap-anywhere text-muted-foreground">
              <span className="font-medium text-strong">{property.name}</span>{" "}
              {broken.get(property.id)!.why}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
