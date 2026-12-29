// A row's value where it stands, in a table and on the row's page: a click changes
// it there, by the way its type is filled in. A type more is one more entry in
// `ways`, and what it says where a value is only read is in `valueInWords`
// (@loom/databases).

import type { Day, Page, Property, PropertyType, StoredValue } from "@loom/contract";
import { pageTitle } from "@loom/contract";
import { useQueryClient } from "@tanstack/react-query";
import type { ComponentType } from "react";
import { setValue } from "../database-query.ts";
import { DateValue } from "./date-value.tsx";
import { valueSpot } from "./from-value-to-value.ts";
import { TickedValue } from "./ticked-value.tsx";
import { TypedValue } from "./typed-value.tsx";

export interface ValueProps {
  property: Property;
  value: StoredValue | null;
  today: Day;
  /** "Length of Harbour wall" */
  label: string;
  /** Its place among the others (`valueSpot`). */
  spot: string;
  /** What stands there while it is empty. */
  empty: string | undefined;
  keep: (value: StoredValue | null) => void;
}

const ways: Record<PropertyType, ComponentType<ValueProps>> = {
  text: TypedValue,
  number: TypedValue,
  checkbox: TickedValue,
  date: DateValue,
};

export function RowValue({
  row,
  property,
  value,
  today,
  empty,
}: {
  row: Page;
  property: Property;
  value: StoredValue | undefined;
  today: Day;
  empty?: string;
}) {
  const queryClient = useQueryClient();
  const Way = ways[property.type];
  const now = value ?? null;
  return (
    <Way
      property={property}
      value={now}
      today={today}
      label={`${property.name} of ${pageTitle(row)}`}
      spot={valueSpot(row.id, property.id)}
      empty={empty}
      keep={(next) => {
        if (next !== now) void setValue(queryClient, row, property, next);
      }}
    />
  );
}
