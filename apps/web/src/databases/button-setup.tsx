// What a Button sets, in its Property's panel: a line for each Property, with the value it
// gives by the way that type is filled in anywhere else. For a Date that can be the day of
// the press. Each change counts at once. What was deleted is skipped, and says so.

import type { ButtonSet, Property, StoredValue } from "@loom/contract";
import { emptyButton, isSettable, newSet, propertiesOf, setsOf, setsToday } from "@loom/databases";
import { t } from "@loom/language";
import { useQueryClient } from "@tanstack/react-query";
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
  database: { setup },
  property: button,
}: {
  databaseId: string;
  database: OpenDatabase;
  property: Property;
}) {
  const queryClient = useQueryClient();
  const pages = usePages();
  const today = useToday();
  const database = pages?.find(({ id }) => id === databaseId);
  if (!database || !today) return null;
  /** What it sets right now: a value that was just made comes a moment after others changed. */
  const setsNow = (): ButtonSet[] =>
    databaseNow(queryClient, databaseId)?.setup.properties.find(({ id }) => id === button.id)
      ?.sets ?? [];
  const keep = (sets: ButtonSet[]) =>
    void changeProperty(queryClient, databaseId, button, { sets });
  const drop = (id: string) => keep(setsNow().filter(({ property }) => property !== id));
  const give = (id: string, to: ButtonSet["to"]) =>
    keep(setsNow().map((set) => (set.property === id ? { ...set, to } : set)));
  const all = setsOf(setup, button, (id) => pages?.find((page) => page.id === id)?.parentId);
  const left = propertiesOf(setup).filter(
    (property) => isSettable(property) && !all.some(({ set }) => set.property === property.id),
  );
  return (
    <div className="flex flex-col gap-2">
      <p id="what-it-sets" className="px-1 text-muted-foreground">
        {all.some(({ to }) => to !== undefined)
          ? t("databases.setup.button.sets")
          : emptyButton(button)}
      </p>
      {all.length > 0 && (
        <ul aria-labelledby="what-it-sets" {...valuesTogether} className="flex flex-col gap-2">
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
                      { id: "today", name: t("databases.setup.button.dayOfPress") },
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
                      spot={valueSpot(button.id, property.id)}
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
