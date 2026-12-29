// What a View asks and shows, in one line, where its Filter and Sort can't be opened:
// "Board by State, rows where Size is Small, sorted by Due".

import type { DatabaseSetup, ViewSettings } from "@loom/contract";
import { columnsFrom, conditionInWords, conditionsOf, sortsOf } from "@loom/databases";
import { layoutNames } from "./layout-names.ts";

export function viewInWords(setup: DatabaseSetup, view: ViewSettings): string {
  const { by } = view.layout === "board" ? columnsFrom(setup, view) : { by: null };
  const asked = conditionsOf(setup, view).map((each) => conditionInWords(setup, each));
  const sorted = sortsOf(setup, view).map(
    ({ property }) => setup.properties.find(({ id }) => id === property)!.name,
  );
  return [
    `${layoutNames[view.layout]}${by ? ` by ${by.name}` : ""}`,
    ...(asked.length > 0
      ? [`rows where ${asked.join(view.match === "all" ? " and " : " or ")}`]
      : []),
    ...(sorted.length > 0 ? [`sorted by ${sorted.join(", then ")}`] : []),
  ].join(", ");
}
