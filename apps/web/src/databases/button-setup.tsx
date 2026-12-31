// What a Button sets, in its Property's panel, and what a rule does (rule-setup.tsx): a line
// for each Property, with the value it gives by the way that type is filled in anywhere else.
// For a Date that can be the day it happens. Each change counts at once. What was deleted is
// skipped, and says so.

import type { ButtonSet, Property, StoredValue } from "@loom/contract";
import { emptyButton, isSettable, newSet, propertiesOf, setsOf, setsToday } from "@loom/databases";
import { t } from "@loom/language";
import { useQueryClient } from "@tanstack/react-query";
import { useId, type ReactNode } from "react";
import { usePages } from "../pages/pages-query.ts";
import { databaseNow, useToday, type OpenDatabase } from "./database-query.ts";
import { inTrash, Line, signed, Skipped } from "./panel-lines.tsx";
import { AddFrom, Picker } from "./picker.tsx";
import { changeProperty } from "./property-changes.ts";
import { valueSpot, valuesTogether } from "./values/from-value-to-value.ts";
import { ways } from "./values/row-value.tsx";

const stop = (property: string) => t("databases.setup.button.stop", { property });

export function ButtonSetup({
  databaseId,
  database,
  property: button,
}: {
  databaseId: string;
  database: OpenDatabase;
  property: Property;
}) {
  const queryClient = useQueryClient();
  /** What it sets right now: a value that was just made comes a moment after others changed. */
  const setsNow = (): ButtonSet[] =>
    databaseNow(queryClient, databaseId)?.setup.properties.find(({ id }) => id === button.id)
      ?.sets ?? [];
  const doesSomething = setsOf(database.setup, button).some(({ to }) => to !== undefined);
  return (
    <SetLines
      databaseId={databaseId}
      database={database}
      sets={button.sets ?? []}
      setsNow={setsNow}
      keep={(sets) => void changeProperty(queryClient, databaseId, button, { sets })}
      title={doesSomething ? t("databases.setup.button.sets") : emptyButton(button)}
      today={t("databases.setup.button.dayOfPress")}
      spot={button.id}
      isFor={isSettable}
    />
  );
}

/** The lines of what is set, and what adds one. */
export function SetLines({
  databaseId,
  database: { setup },
  sets,
  setsNow,
  keep,
  title,
  end,
  today: todayName,
  spot,
  isFor,
}: {
  databaseId: string;
  database: OpenDatabase;
  sets: readonly ButtonSet[];
  setsNow: () => ButtonSet[];
  keep: (sets: ButtonSet[]) => void;
  /** Over them. */
  title: string;
  /** At the end of that. */
  end?: ReactNode;
  /** What the day is called on which it happens. */
  today: string;
  /** Tells its values from those of another list. */
  spot: string;
  /** Which Properties a line can be added for. */
  isFor: (property: Property) => boolean;
}) {
  const pages = usePages();
  const today = useToday();
  const titled = useId();
  const database = pages?.find(({ id }) => id === databaseId);
  if (!database || !today) return null;
  const drop = (id: string) => keep(setsNow().filter(({ property }) => property !== id));
  const give = (id: string, to: ButtonSet["to"]) =>
    keep(setsNow().map((set) => (set.property === id ? { ...set, to } : set)));
  const homeOf = (id: string) => pages?.find((page) => page.id === id)?.parentId;
  const all = setsOf(setup, { sets: [...sets] }, homeOf);
  const left = propertiesOf(setup).filter(
    (property) => isFor(property) && !all.some(({ set }) => set.property === property.id),
  );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5">
        <p id={titled} className="min-w-0 flex-1 px-1 text-muted-foreground">
          {title}
        </p>
        {end}
      </div>
      {all.length > 0 && (
        <ul aria-labelledby={titled} {...valuesTogether} className="flex flex-col gap-2">
          {all.map(({ set, property, to, skipped }) => {
            if (!property || to === undefined) {
              return (
                <Skipped
                  key={set.property}
                  skipped={{
                    name: property?.name ?? t("databases.setup.aProperty"),
                    why: `${skipped}.`,
                  }}
                  dropLabel={stop(property?.name ?? t("databases.setup.aProperty"))}
                  drop={() => drop(set.property)}
                  inTrash={inTrash(setup, set)}
                />
              );
            }
            const Way = ways[property.type];
            const isToday = setsToday(to);
            return (
              <Line
                key={set.property}
                name={property.name}
                dropLabel={stop(property.name)}
                drop={() => drop(set.property)}
              >
                {property.type === "date" && (
                  <Picker
                    label={t("databases.setup.button.whichDay", { property: property.name })}
                    now={isToday ? "today" : "day"}
                    choices={[
                      { id: "today", name: todayName },
                      { id: "day", name: t("databases.setup.button.aDay") },
                    ]}
                    onPick={(which) =>
                      give(set.property, which === "today" ? { today: true } : today)
                    }
                  />
                )}
                {!isToday && (
                  <span className="min-w-24 flex-1">
                    <Way
                      row={database}
                      property={property}
                      value={to}
                      failure={undefined}
                      today={today}
                      label={t("databases.setup.button.what", { property: property.name })}
                      spot={valueSpot(spot, property.id)}
                      empty={t("databases.cell.empty")}
                      keep={(next) => give(set.property, next)}
                      inSetup={{ now: () => heldIn(setsNow(), property.id) }}
                    />
                  </span>
                )}
                {skipped && (
                  <p className="basis-full px-1 text-xs text-muted-foreground">
                    {t("databases.setup.button.misses", { property: property.name, why: skipped })}
                  </p>
                )}
              </Line>
            );
          })}
        </ul>
      )}
      {left.length > 0 && (
        <AddFrom
          label={t("databases.setup.button.add")}
          choices={left.map(signed)}
          onAdd={(id) => keep([...setsNow(), newSet(left.find((each) => each.id === id)!)])}
        />
      )}
      {left.length === 0 && all.length === 0 && (
        <p className="px-1 text-xs text-muted-foreground">
          {t("databases.setup.button.nothingToSet")}
        </p>
      )}
    </div>
  );
}

const heldIn = (sets: readonly ButtonSet[], id: string): StoredValue | null => {
  const to = sets.find(({ property }) => property === id)?.to ?? null;
  return setsToday(to) ? null : to;
};
