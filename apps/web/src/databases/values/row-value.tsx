// A row's value where it stands, in a table and on the row's page: a click changes
// it there, by the way its type is filled in. A type more is one more entry in
// `ways`, and what it says where a value is only read is in `valueInWords`
// (@loom/databases).

import type { Day, Page, Property, PropertyType, StoredValue } from "@loom/contract";
import { pageTitle } from "@loom/contract";
import { isMirror, sameValue, type Failure } from "@loom/databases";
import { t } from "@loom/language";
import { useQueryClient } from "@tanstack/react-query";
import { use, type ComponentType, type ReactNode } from "react";
import { setValue } from "../database-query.ts";
import { useIsFilling } from "../fills-query.ts";
import { OnlyToRead } from "../only-to-read.ts";
import { ButtonValue } from "./button-value.tsx";
import { DateValue } from "./date-value.tsx";
import { FilesValue } from "./files-value.tsx";
import { FormulaValue } from "./formula-value.tsx";
import { valueSpot } from "./from-value-to-value.ts";
import { PagesValue } from "./pages-value.tsx";
import { PickedValue } from "./picked-value.tsx";
import { TickedValue } from "./ticked-value.tsx";
import { TypedValue } from "./typed-value.tsx";
import { WordsOfValue } from "./words-of-value.tsx";

export interface ValueProps {
  /** The Page that holds it: the row, or for what is set up the Database (`inSetup`). */
  row: Page;
  property: Property;
  value: StoredValue | null;
  /** Why a Formula has none. */
  failure: Failure | undefined;
  today: Day;
  /** "Length of Harbour wall" */
  label: string;
  /** Its place among the others (`valueSpot`). */
  spot: string;
  /** What stands there while it is empty. */
  empty: string | undefined;
  keep: (value: StoredValue | null) => void;
  /**
   * Opens the panel of its Property at the value: what can be picked, or a Formula's line;
   * not everywhere.
   */
  setUp?: ((at: HTMLElement) => void) | undefined;
  /** It is no row's value, but one that is set up, as what a Button sets: what it is right now. */
  inSetup?: { now: () => StoredValue | null } | undefined;
}

export const ways: Record<PropertyType, ComponentType<ValueProps>> = {
  text: TypedValue,
  number: TypedValue,
  checkbox: TickedValue,
  date: DateValue,
  web: TypedValue,
  choice: PickedValue,
  tags: PickedValue,
  status: PickedValue,
  pages: PagesValue,
  files: FilesValue,
  formula: FormulaValue,
  button: ButtonValue,
  // Only read as well: a press shows how it is set up.
  id: FormulaValue,
  // When a row was made and last changed is only read.
  created: WordsOfValue,
  edited: WordsOfValue,
};

export function RowValue({
  row,
  property,
  value,
  failure,
  today,
  empty,
  setUp,
  onKept,
}: {
  row: Page;
  property: Property;
  value: StoredValue | undefined;
  failure?: Failure | undefined;
  today: Day;
  empty?: string;
  setUp?: ValueProps["setUp"];
  /** It was changed. */
  onKept?: (value: StoredValue | null) => void;
}) {
  const queryClient = useQueryClient();
  const Way = ways[property.type];
  const now = value ?? null;
  // While it isn't known which rows link here, what is picked would put them all out.
  const isUnknown = isMirror(property) && failure !== undefined;
  if (use(OnlyToRead) || isUnknown) {
    return <WordsOfValue property={property} value={now} failure={failure} today={today} />;
  }
  const drawn = (whileEmpty = empty) => (
    <Way
      row={row}
      property={property}
      value={now}
      failure={failure}
      today={today}
      label={t("databases.cell.of", { property: property.name, row: pageTitle(row) })}
      spot={valueSpot(row.id, property.id)}
      empty={whileEmpty}
      keep={(next) => {
        if (sameValue(next, now)) return;
        void setValue(queryClient, row, property, next);
        onKept?.(next);
      }}
      setUp={setUp}
    />
  );
  // The same around it whether it is empty or not: the person may be typing in there.
  return property.fill ? <WhileFilling row={row}>{drawn}</WhileFilling> : drawn();
}

/** Says of an empty value that Claude is finding it out, while that is so. */
function WhileFilling({
  row,
  children: drawn,
}: {
  row: Page;
  children: (whileEmpty?: string) => ReactNode;
}) {
  return drawn(useIsFilling(row) ? t("databases.cell.filling") : undefined);
}
