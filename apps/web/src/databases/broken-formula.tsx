// A Formula that worked and doesn't any more: the sign at its name wherever that shows,
// why, and the way back. What it reads comes out of the Trash, or gets the type again
// that the line worked with, which the server knows for as long as single changes are kept.

import type { Property, PropertyFit, TypeBefore } from "@loom/contract";
import { namedIn } from "@loom/formula";
import { t } from "@loom/language";
import { cn } from "@loom/ui/lib/class-names";
import { useQueries, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { use, useState } from "react";
import { orpc } from "../rpc/client.ts";
import { restore, useRestoring } from "../trash/deleting.ts";
import { useTrash } from "../trash/trash-query.ts";
import { entryTitle } from "../trash/trash-words.ts";
import { useOtherDatabases, type OpenDatabase } from "./database-query.ts";
import { OnlyToRead } from "./only-to-read.ts";
import { changeType } from "./property-changes.ts";

/** Why a Formula doesn't work any more, and what would put it right; neither for one that is gone for good. */
export interface Broken {
  /** The Database it is in; what puts it right can be in another one. */
  databaseId: string;
  why: string;
  /** What is in the Trash, and what it is called. */
  gone?: { id: string; name: string };
  /** What has another type, and what it is called. */
  changed?: TypeBefore & { called: string };
}

/**
 * Asked again whenever the reason is another one, or what the line at fault names has
 * another type: `properties` are those of every Database.
 */
export const typeBeforeQuery = (
  databaseId: string,
  propertyId: string,
  { message, broken = propertyId }: { message: string; broken?: string | undefined },
  properties: readonly Property[],
) => {
  const input = { databaseId, propertyId };
  const line = properties.find(({ id }) => id === broken)?.formula ?? "";
  const types = namedIn(line).map((id) => properties.find((each) => each.id === id)?.type ?? "");
  return {
    ...orpc.database.typeBefore.queryOptions({ input }),
    queryKey: [...orpc.database.typeBefore.queryKey({ input }), message, ...types],
  };
};

/** Which of a Database's Formulas don't work any more, by their ids. */
export function useBroken(
  databaseId: string,
  { setup, formulas }: Pick<OpenDatabase, "setup" | "formulas">,
): ReadonlyMap<string, Broken> {
  const trash = useTrash();
  const others = useOtherDatabases(databaseId);
  const homeOf = (id: string) =>
    others?.find(({ properties }) => properties.some((each) => each.id === id));
  /** With its Database, for one of another: that can have the name of one here. */
  const called = (id: string, name: string) => {
    const home = homeOf(id);
    return home ? t("databases.setup.formula.of", { name, database: home.name }) : name;
  };
  const nameNow = (id: string) =>
    [setup, homeOf(id)].flatMap((each) => each?.properties ?? []).find((each) => each.id === id)
      ?.name;
  const properties = [setup, ...(others ?? [])].flatMap((each) => each.properties);
  const broken = setup.properties.flatMap(({ id, type, deleted }) => {
    const { problem } = type === "formula" && !deleted ? formulas.of(id) : {};
    return problem ? [{ id, problem }] : [];
  });
  const before = useQueries({
    queries: broken.map(({ id, problem }) => ({
      ...typeBeforeQuery(databaseId, id, problem, properties),
      enabled: !problem.deleted,
    })),
  });
  return new Map(
    broken.map(({ id, problem }, index): [string, Broken] => {
      const { message: why, deleted, broken: atFault } = problem;
      if (deleted) {
        const goneId = deleted.property ?? deleted.database;
        const entry = trash?.find((each) => each.id === goneId);
        const name =
          (entry && entryTitle(entry)) ?? nameNow(goneId) ?? t("databases.setup.formula.it");
        return [id, { databaseId, why, gone: { id: goneId, name: called(goneId, name) } }];
      }
      const changed = before[index]?.data;
      if (!changed) return [id, { databaseId, why }];
      const { id: changedId, name, type } = changed.property;
      const known = { ...changed, called: called(changedId, name) };
      const reason = t(`databases.setup.formula.isNow.${type}`, { name: known.called });
      const of = atFault && nameNow(atFault);
      const all = of ? t("databases.setup.formula.atFault", { name: of, why: reason }) : reason;
      return [id, { databaseId, why: all, changed: known }];
    }),
  );
}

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
  const { databaseId: at, gone, changed } = broken ?? {};
  const restoring = useRestoring(gone?.id ?? "");
  const [changing, setChanging] = useState(false);
  if (gone) {
    return {
      label: t("databases.setup.restore", { name: gone.name }),
      waiting: restoring,
      go: async () => {
        await restore(queryClient, gone.id, at);
        return null;
      },
    };
  }
  if (!changed) return undefined;
  return {
    label: t(`databases.setup.formula.backTo.${changed.was}`, { name: changed.called }),
    waiting: changing,
    go: async (emptying = 0) => {
      setChanging(true);
      const asks = await giveBack(queryClient, changed, { emptying, at });
      setChanging(false);
      return asks;
    },
  };
}

const giveBack = (
  queryClient: QueryClient,
  { databaseId, property, was }: TypeBefore,
  { emptying, at }: { emptying: number; at: string | undefined },
) => changeType(queryClient, databaseId, property, { type: was, emptying, again: true, at });

/** What a button with a Property's name is called while that is a broken Formula: "Total: Price was deleted." */
export const withWhy = ({ name }: Pick<Property, "name">, broken: Broken | undefined) =>
  broken ? { "aria-label": `${name}: ${broken.why}` } : {};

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
  const onlyToRead = use(OnlyToRead);
  const shown = properties.filter(({ id }) => broken.has(id));
  if (shown.length === 0) return null;
  const line = "flex min-h-row max-w-full items-start gap-2 py-1.5 text-left text-row";
  const says = ({ id, name }: (typeof shown)[number]) => (
    <>
      <TriangleAlert aria-hidden className="mt-0.75 size-3.5 shrink-0 text-needs-you-foreground" />
      <span className="min-w-0 wrap-anywhere text-muted-foreground">
        <span className="font-medium text-strong">{name}:</span> {broken.get(id)!.why}
      </span>
    </>
  );
  return (
    <ul aria-label={t("databases.view.brokenFormulas")} className="flex flex-col pb-1.5">
      {shown.map((property) => (
        <li key={property.id} className={onlyToRead ? line : undefined}>
          {onlyToRead ? (
            says(property)
          ) : (
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={(event) => open(property, event.currentTarget)}
              className={cn(
                line,
                "-ml-2 rounded-lg px-2 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
              )}
            >
              {says(property)}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
