// A Checkbox: a click anywhere in its place ticks it, or no longer.

import { Checkbox } from "@loom/ui/components/checkbox";
import type { ValueProps } from "./row-value.tsx";

export function TickedValue({ value, label, spot, keep }: ValueProps) {
  return (
    <label
      data-value={spot}
      className="flex min-h-7.5 w-full items-center rounded-md px-2 hover:bg-accent touch:min-h-11"
    >
      <Checkbox
        aria-label={label}
        checked={value === true}
        onCheckedChange={(on) => keep(on || null)}
      />
    </label>
  );
}
