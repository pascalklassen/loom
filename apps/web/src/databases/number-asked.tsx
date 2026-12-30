// The number a condition compares with, or a bar is full at, typed in its panel. It is read as a value of its
// Property is: 15 is 15% where that shows percent. What can't be read stays, with the reason.

import type { Property } from "@loom/contract";
import { readTyped, shownType, valueToEdit } from "@loom/databases";
import { t } from "@loom/language";
import { Input } from "@loom/ui/components/input";
import { cn } from "@loom/ui/lib/class-names";
import { useId, useState } from "react";
import { useToday } from "./database-query.ts";

export function NumberAsked({
  property,
  value,
  label = t("databases.lines.which", { property: property.name }),
  faultOf = () => null,
  size = "sm",
  keep,
}: {
  property: Property;
  value: number;
  label?: string;
  /** What is wrong with a number that can be read, in a sentence. */
  faultOf?: (value: number) => string | null;
  /** As high as the menus beside it. */
  size?: "sm" | "default";
  keep: (value: number) => void;
}) {
  const today = useToday();
  const why = useId();
  /** What the person typed, until it is kept. */
  const [typed, setTyped] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  // A Formula that gives a Number is asked as one is.
  const asNumber = { ...property, type: shownType(property) };
  const keepTyped = () => {
    if (typed === null || !today) return;
    const read = readTyped(asNumber, typed, today);
    if ("trouble" in read) return setTrouble(read.trouble);
    const fault = typeof read.value === "number" ? faultOf(read.value) : null;
    if (fault !== null) return setTrouble(fault);
    // Nothing isn't a number to compare with: the one it had counts still.
    if (typeof read.value === "number" && read.value !== value) keep(read.value);
    setTyped(null);
  };
  return (
    <span className="flex min-w-0 flex-col gap-1">
      <Input
        className={cn("w-20", size === "sm" && "h-7")}
        aria-label={label}
        aria-invalid={trouble !== null || undefined}
        aria-describedby={trouble === null ? undefined : why}
        inputMode="decimal"
        enterKeyHint="done"
        autoCapitalize="none"
        value={typed ?? valueToEdit(asNumber, value)}
        onFocus={({ target }) => target.select()}
        onChange={({ target }) => {
          setTyped(target.value);
          setTrouble(null);
        }}
        onBlur={keepTyped}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          keepTyped();
        }}
      />
      {trouble !== null && (
        <span id={why} role="alert" className="text-xs text-destructive">
          {trouble}
        </span>
      )}
    </span>
  );
}
