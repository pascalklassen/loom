// What Claude fills in by itself (docs/adr/0024), in the panel of a Property that it can: a
// switch, what to put there, and a press for the rows there are. What Claude is at stands
// there with a way to stop it, and why it couldn't.

import { maxFillAsk, rowsIn, type Property } from "@loom/contract";
import { takesFill } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import { Switch } from "@loom/ui/components/switch";
import { Textarea } from "@loom/ui/components/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef } from "react";
import { sayWithReason } from "../failure.ts";
import { usePages } from "../pages/pages-query.ts";
import { orpc } from "../rpc/client.ts";
import { atOnce, databaseNow, type OpenDatabase } from "./database-query.ts";
import { fillsQuery } from "./fills-query.ts";
import { changeProperty } from "./property-changes.ts";

interface OfProperty {
  databaseId: string;
  database: OpenDatabase;
  property: Property;
}

export function FillSetup({ databaseId, database, property }: OfProperty) {
  const queryClient = useQueryClient();
  if (!takesFill(property)) return null;
  const { fill } = property;
  return (
    <div className="flex flex-col gap-2">
      <Switch
        className="mx-1"
        checked={fill !== undefined}
        onCheckedChange={(on) =>
          void changeProperty(queryClient, databaseId, property, { fill: on ? { ask: "" } : null })
        }
      >
        {t("databases.setup.fill.claude")}
      </Switch>
      {fill && (
        <>
          <AskField databaseId={databaseId} property={property} ask={fill.ask} />
          <RowsToFill databaseId={databaseId} database={database} property={property} />
        </>
      )}
    </div>
  );
}

/** What Claude is to put there. Leaving the field keeps it, and so does shutting the panel. */
function AskField({
  databaseId,
  property,
  ask,
}: {
  databaseId: string;
  property: Property;
  ask: string;
}) {
  const queryClient = useQueryClient();
  const about = useId();
  const typed = useRef<string>(null);
  const keep = () => {
    const words = typed.current?.trim();
    typed.current = null;
    // It may have been switched off in the same moment.
    const now = databaseNow(queryClient, databaseId)?.setup.properties.find(
      ({ id }) => id === property.id,
    )?.fill;
    if (words === undefined || !now || words === now.ask) return;
    void changeProperty(queryClient, databaseId, property, { fill: { ask: words } });
  };
  const keepLast = useRef(keep);
  useEffect(() => {
    keepLast.current = keep;
  });
  useEffect(() => () => keepLast.current(), []);
  return (
    <div className="flex flex-col gap-1.5">
      <Textarea
        // What someone else wrote meanwhile shows, unless the person is typing.
        key={ask}
        rows={2}
        aria-label={t("databases.setup.fill.what")}
        aria-describedby={about}
        placeholder={t("databases.setup.fill.byName", { property: property.name })}
        maxLength={maxFillAsk}
        className="max-h-40 min-h-0 touch:min-h-11"
        defaultValue={ask}
        onChange={(event) => (typed.current = event.target.value)}
        onBlur={keep}
      />
      <p id={about} className="px-1 text-xs text-muted-foreground">
        {t("databases.setup.fill.about")}
      </p>
    </div>
  );
}

/** Has Claude see to the rows there are, and says how that goes. */
function RowsToFill({ databaseId, database, property }: OfProperty) {
  const pages = usePages();
  const { data: fills } = useQuery(fillsQuery(databaseId));
  const fillRows = useMutation(
    orpc.database.fillRows.mutationOptions({
      ...atOnce,
      onSuccess: ({ rows }) => {
        if (rows === 0) toast(t("databases.setup.fill.nothing"));
      },
      onError: (error) =>
        sayWithReason(t("databases.failed.fillRows", { property: property.name }), error),
    }),
  );
  const stop = useMutation(
    orpc.database.stopFilling.mutationOptions({
      ...atOnce,
      onError: (error) => sayWithReason(t("databases.failed.stopFilling"), error),
    }),
  );
  const rows = rowsIn(pages ?? [], { id: databaseId });
  if (!fills || rows.length === 0) return null;
  const start = () => fillRows.mutate({ databaseId, propertyId: property.id });
  if (fills.waiting > 0) {
    return (
      <div className="flex min-h-row items-center gap-2 px-1">
        <p role="status" className="min-w-0 flex-1 text-muted-foreground">
          {t("databases.setup.fill.waiting", { count: fills.waiting })}
        </p>
        <Button
          variant="outline"
          size="sm"
          disabled={stop.isPending}
          onClick={() => stop.mutate({ databaseId })}
        >
          {t("databases.setup.fill.stop")}
        </Button>
      </div>
    );
  }
  const empty = rows.filter(({ id }) => database.valuesOf(id)[property.id] === undefined).length;
  return (
    <>
      {fills.failed && (
        <p role="alert" className="px-1 text-xs wrap-anywhere text-destructive">
          {t("databases.setup.fill.failed", { count: fills.failed.rows, why: fills.failed.why })}
        </p>
      )}
      <Button
        variant="outline"
        size="sm"
        className="mx-1 self-start"
        disabled={fillRows.isPending}
        onClick={start}
      >
        {fills.failed
          ? t("common.tryAgain")
          : empty > 0
            ? t("databases.setup.fill.now", { count: empty })
            : t("databases.setup.fill.again")}
      </Button>
    </>
  );
}
