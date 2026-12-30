// When Loom puts today in a Date by itself, in its Property's panel: in each new row, and as
// one of the Properties listed there is given a value. Each change counts at once. What was
// deleted counts for nothing, and says so.

import type { Property, TodayWhen } from "@loom/contract";
import { isFollowable, propertiesOf } from "@loom/databases";
import { t } from "@loom/language";
import { Checkbox } from "@loom/ui/components/checkbox";
import { useQueryClient } from "@tanstack/react-query";
import { databaseNow, type OpenDatabase } from "./database-query.ts";
import { inTrash, Line, signed, Skipped } from "./panel-lines.tsx";
import { AddFrom } from "./picker.tsx";
import { changeProperty } from "./property-changes.ts";

const never: TodayWhen = { made: false, changed: [] };

const stop = (property: string) => t("databases.setup.today.stop", { property });

export function TodaySetup({
  databaseId,
  database: { setup },
  property: date,
}: {
  databaseId: string;
  database: OpenDatabase;
  property: Property;
}) {
  const queryClient = useQueryClient();
  const { made, changed } = date.todayWhen ?? never;
  /** Right now: two changes can come close after each other. */
  const now = () =>
    databaseNow(queryClient, databaseId)?.setup.properties.find(({ id }) => id === date.id)
      ?.todayWhen ?? never;
  const keep = (part: Partial<TodayWhen>) =>
    void changeProperty(queryClient, databaseId, date, { todayWhen: { ...now(), ...part } });
  const left = propertiesOf(setup).filter(
    (each) => isFollowable(each, date) && !changed.includes(each.id),
  );
  return (
    <div className="flex flex-col gap-1.5">
      <Checkbox className="mx-1" checked={made} onCheckedChange={(on) => keep({ made: on })}>
        {t("databases.setup.today.inNew")}
      </Checkbox>
      {changed.length > 0 && (
        <>
          <p id="today-when" className="px-1 text-muted-foreground">
            {t("databases.setup.today.whenThese")}
          </p>
          <ul aria-labelledby="today-when" className="flex flex-col gap-1.5">
            {changed.map((id) => {
              const property = setup.properties.find((each) => each.id === id);
              const drop = () => keep({ changed: now().changed.filter((each) => each !== id) });
              if (property && !property.deleted && isFollowable(property, date)) {
                return (
                  <Line key={id} name={property.name} dropLabel={stop(property.name)} drop={drop}>
                    {null}
                  </Line>
                );
              }
              return (
                <Skipped
                  key={id}
                  skipped={{
                    name: property?.name ?? t("databases.setup.aProperty"),
                    why: `${t("databases.skipped.deleted")}.`,
                  }}
                  dropLabel={stop(property?.name ?? t("databases.setup.aProperty"))}
                  drop={drop}
                  inTrash={inTrash(setup, { property: id })}
                />
              );
            })}
          </ul>
        </>
      )}
      {left.length > 0 && (
        <AddFrom
          label={t(
            changed.length === 0
              ? "databases.setup.today.whenSomething"
              : "databases.setup.today.another",
          )}
          choices={left.map(signed)}
          onAdd={(id) => keep({ changed: [...now().changed, id] })}
        />
      )}
    </div>
  );
}
