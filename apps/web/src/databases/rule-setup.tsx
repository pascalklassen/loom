// What a row's other Properties are set to as this one becomes a value, in the panel of a
// Status, a Choice or a Checkbox: "When it becomes Done", with a line for each Property, as
// for a Button. The value comes in the same moment, and one Undo takes back both.

import type { Property, Rule } from "@loom/contract";
import { becomesInWords, isSettable, newSet, optionsOf, propertiesOf } from "@loom/databases";
import { t } from "@loom/language";
import { useQueryClient } from "@tanstack/react-query";
import { SetLines } from "./button-setup.tsx";
import { databaseNow, type OpenDatabase } from "./database-query.ts";
import { Drop } from "./panel-lines.tsx";
import { AddFrom } from "./picker.tsx";
import { changeProperty } from "./property-changes.ts";

const idOf = ({ becomes }: Pick<Rule, "becomes">) => String(becomes);

export function RuleSetup({
  databaseId,
  database,
  property,
}: {
  databaseId: string;
  database: OpenDatabase;
  property: Property;
}) {
  const queryClient = useQueryClient();
  const rules = property.rules ?? [];
  /** Right now: two changes can come close after each other. */
  const now = () =>
    databaseNow(queryClient, databaseId)?.setup.properties.find(({ id }) => id === property.id)
      ?.rules ?? [];
  const keep = (next: Rule[]) =>
    void changeProperty(queryClient, databaseId, property, { rules: next });
  const isFor = (each: Property) => isSettable(each) && each.id !== property.id;
  const all: Rule["becomes"][] =
    property.type === "checkbox" ? [true, false] : optionsOf(property).map(({ id }) => id);
  const left = all.filter((becomes) => !rules.some((rule) => rule.becomes === becomes));
  const others = propertiesOf(database.setup).filter(isFor);
  // There is nothing that it could set.
  if (others.length === 0 && rules.length === 0) return null;
  /** A day to fill in is what is most often meant. */
  const begin = others.find(({ type }) => type === "date");
  return (
    <div className="flex flex-col gap-3">
      {rules.map((rule) => {
        const value = becomesInWords(property, rule);
        const its = (each: Rule) => each.becomes === rule.becomes;
        return (
          <SetLines
            key={idOf(rule)}
            databaseId={databaseId}
            database={database}
            sets={rule.sets}
            setsNow={() => now().find(its)?.sets ?? []}
            keep={(sets) => keep(now().map((each) => (its(each) ? { ...each, sets } : each)))}
            title={
              value === null
                ? t("databases.setup.rules.valueGone")
                : t("databases.setup.rules.when", { value })
            }
            end={
              <Drop
                label={t("databases.setup.rules.stop", {
                  value: value ?? t("databases.setup.rules.aValue"),
                })}
                drop={() => keep(now().filter((each) => !its(each)))}
              />
            }
            today={t("databases.setup.rules.today")}
            daysOn={t("databases.setup.rules.daysOn")}
            spot={`${property.id}:${idOf(rule)}`}
            isFor={isFor}
          />
        );
      })}
      {left.length > 0 && others.length > 0 && (
        <AddFrom
          label={t("databases.setup.rules.add")}
          choices={left.map((becomes) => ({
            id: String(becomes),
            name: becomesInWords(property, { becomes })!,
          }))}
          onAdd={(id) =>
            keep([
              ...now(),
              {
                becomes: left.find((each) => String(each) === id)!,
                sets: begin ? [newSet(begin)] : [],
              },
            ])
          }
        />
      )}
    </div>
  );
}
