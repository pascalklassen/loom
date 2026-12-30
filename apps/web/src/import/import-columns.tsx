// Where each column of a file goes: its name with a cell of it, and beside that the rows'
// titles, a Property, a new one of a type, or nowhere.

import type { CsvTarget, DatabaseSetup, PropertyType } from "@loom/contract";
import {
  importableIn,
  newForColumn,
  titleNameOf,
  typeName,
  typesFromCsv,
  type CsvPlan,
  type CsvTable,
} from "@loom/databases";
import { t } from "@loom/language";
import { Picker } from "../databases/picker.tsx";
import { TypeSign } from "../databases/property-types.tsx";
import { exampleOf } from "./csv-file.ts";

/** What a Picker has for a target. */
const idOf = (to: CsvTarget): string =>
  to === null ? "nowhere" : to === "title" ? "title" : "new" in to ? "new" : to.property;

export function ImportColumns({
  table,
  setup,
  targets,
  onPick,
}: {
  table: CsvTable;
  setup: Pick<DatabaseSetup, "properties" | "titleName">;
  targets: CsvPlan["targets"];
  onPick: (targets: CsvTarget[]) => void;
}) {
  const properties = importableIn(setup);
  /** Two columns can't go to the same place: the one before goes nowhere. */
  const put = (column: number, to: CsvTarget) =>
    onPick(
      targets.map((each, index) => {
        if (index === column) return to;
        const isTaken = to !== null && idOf(to) !== "new" && idOf(each) === idOf(to);
        return isTaken ? null : each;
      }),
    );
  /** Its name is free among those that are there, and those that other columns make. */
  const made = (column: number) => {
    const others = targets.flatMap((to, index) =>
      index !== column && to && typeof to === "object" && "new" in to
        ? { ...to.new, id: String(index), position: index, deleted: false }
        : [],
    );
    return newForColumn(table, column, {
      ...setup,
      properties: [...setup.properties, ...others],
    });
  };
  return (
    <ul aria-label={t("imports.columns")} className="flex flex-col divide-y">
      {table.names.map((name, column) => {
        const to = targets[column]!;
        const isNew = to !== null && typeof to === "object" && "new" in to;
        return (
          <li key={name} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2">
            <span className="flex min-w-32 flex-1 flex-col">
              <span className="truncate font-medium text-strong" title={name}>
                {name}
              </span>
              <span className="truncate text-2xs text-muted-foreground">
                {exampleOf(table, column) || t("imports.empty")}
              </span>
            </span>
            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
              <Picker
                label={t("imports.goesTo", { column: name })}
                now={idOf(to)}
                words={isNew ? t("imports.new", { name: to.new.name }) : undefined}
                choices={[
                  { id: "title", name: titleNameOf(setup) },
                  ...properties.map((property) => ({
                    id: property.id,
                    name: property.name,
                    sign: <TypeSign type={property.type} />,
                  })),
                  { id: "new", name: t("imports.newProperty") },
                  { id: "nowhere", name: t("imports.nowhere") },
                ]}
                onPick={(id) =>
                  put(
                    column,
                    id === "nowhere"
                      ? null
                      : id === "title"
                        ? "title"
                        : id === "new"
                          ? { new: made(column) }
                          : { property: id },
                  )
                }
              />
              {isNew && (
                <Picker<PropertyType>
                  label={t("imports.typeOf", { name: to.new.name })}
                  now={to.new.type}
                  choices={typesFromCsv.map((type) => ({
                    id: type,
                    name: typeName(type),
                    sign: <TypeSign type={type} />,
                  }))}
                  onPick={(type) => {
                    const { look } = made(column);
                    put(column, {
                      new: {
                        name: to.new.name,
                        type,
                        ...(type === "number" && look ? { look } : {}),
                      },
                    });
                  }}
                />
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
