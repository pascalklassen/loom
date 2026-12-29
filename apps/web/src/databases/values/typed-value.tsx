// A value typed right in its place: a Text or a Number. Enter keeps it, Tab goes on to
// the next one, Esc leaves it as it was, and leaving the field keeps it too. What
// can't be read stays open and says why.

import { readValue, valueInWords, valueToEdit } from "@loom/databases";
import { Input } from "@loom/ui/components/input";
import { Popover, PopoverAnchor, PopoverContent } from "@loom/ui/components/popover";
import { useId, useState } from "react";
import { flushSync } from "react-dom";
import { focusValue, goToValue } from "./from-value-to-value.ts";
import type { ValueProps } from "./row-value.tsx";
import { ValueButton } from "./value-button.tsx";

export function TypedValue({ property, value, today, label, spot, empty, keep }: ValueProps) {
  const [typing, setTyping] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const why = useId();
  const isNumber = property.type === "number";
  if (!typing) {
    return (
      <ValueButton
        data-typed=""
        label={label}
        words={valueInWords(property, value, today)}
        spot={spot}
        empty={empty}
        atEnd={isNumber}
        onClick={() => setTyping(true)}
      />
    );
  }
  /** Whether the words could be kept. */
  const keepWords = (words: string): boolean => {
    const read = readValue(property, words, today);
    if ("trouble" in read) {
      setTrouble(read.trouble);
      return false;
    }
    keep(read.value);
    return true;
  };
  // Now, so that the key after this one finds what comes next.
  const leave = () =>
    flushSync(() => {
      setTyping(false);
      setTrouble(null);
    });
  return (
    <Popover open={trouble !== null}>
      <PopoverAnchor asChild>
        <span data-value={spot} data-typed="" className="block">
          <Input
            variant={isNumber ? "numberInPlace" : "inPlace"}
            // Its column stays as wide as it is.
            size={1}
            className="min-w-16"
            autoFocus
            aria-label={label}
            aria-invalid={trouble !== null || undefined}
            aria-describedby={trouble === null ? undefined : why}
            inputMode={isNumber ? "decimal" : "text"}
            enterKeyHint="done"
            autoCapitalize="none"
            defaultValue={valueToEdit(property, value)}
            onFocus={(event) => event.target.select()}
            onChange={() => setTrouble(null)}
            onBlur={(event) => {
              if (!keepWords(event.target.value)) return;
              setTyping(false);
              setTrouble(null);
            }}
            onKeyDown={(event) => {
              // While a word is composed, Enter only takes it.
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape") {
                // Nothing else that Esc could close closes with it.
                event.preventDefault();
                event.stopPropagation();
                leave();
                focusValue(spot);
              } else if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault();
                if (!keepWords(event.currentTarget.value)) return;
                leave();
                if (event.key === "Enter") focusValue(spot);
                else goToValue(spot, event.shiftKey ? -1 : 1);
              }
            }}
          />
        </span>
      </PopoverAnchor>
      {/* Over the table, which would cut it off at its last row. */}
      <PopoverContent
        id={why}
        role="alert"
        sideOffset={4}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <p className="text-xs text-destructive">{trouble}</p>
      </PopoverContent>
    </Popover>
  );
}
