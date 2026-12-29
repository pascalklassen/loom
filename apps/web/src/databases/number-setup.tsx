// How a Number looks, in its Property's panel: what it stands for, and how many
// decimals it shows. What a row holds stays the number it is.

import { counted, mostDecimals, numberLooks, type NumberLook, type Property } from "@loom/contract";
import { lookNames } from "@loom/databases";
import { useQueryClient } from "@tanstack/react-query";
import { Picker } from "./picker.tsx";
import { changeProperty } from "./property-changes.ts";

/** As many as each number has. */
const asNeeded = "as-needed";

export function NumberSetup({ databaseId, property }: { databaseId: string; property: Property }) {
  const queryClient = useQueryClient();
  const change = (to: { look: NumberLook | null } | { decimals: number | null }) =>
    void changeProperty(queryClient, databaseId, property, to);
  const { look = null, decimals } = property;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-h-row items-center gap-2 px-1">
        <span className="w-18 shrink-0 text-muted-foreground">Looks like</span>
        <Picker<NumberLook | null>
          label="Looks like"
          now={look}
          size="default"
          choices={[
            { id: null, name: "Plain number" },
            ...numberLooks.map((id) => ({ id, name: lookNames[id] })),
          ]}
          onPick={(next) => change({ look: next })}
        />
      </div>
      <div className="flex min-h-row items-center gap-2 px-1">
        <span className="w-18 shrink-0 text-muted-foreground">Decimals</span>
        <Picker
          label="Decimals"
          now={decimals === undefined ? asNeeded : String(decimals)}
          size="default"
          choices={[
            { id: asNeeded, name: "As needed" },
            ...Array.from({ length: mostDecimals + 1 }, (_, many) => ({
              id: String(many),
              name: many === 0 ? "None" : counted(many, "decimal"),
            })),
          ]}
          onPick={(next) => change({ decimals: next === asNeeded ? null : Number(next) })}
        />
      </div>
    </div>
  );
}
