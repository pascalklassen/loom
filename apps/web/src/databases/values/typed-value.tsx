// A value typed right in its place: a Text, a Number or a Web address. Enter keeps it, Tab goes on to
// the next one, Esc leaves it as it was, and leaving the field keeps it too. What
// can't be read stays open and says why. A Web address that is there opens on a click,
// and a pencil beside it changes it.

import type { PropertyType } from "@loom/contract";
import { readTyped, valueInWords, valueToEdit } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Input } from "@loom/ui/components/input";
import { Popover, PopoverAnchor, PopoverContent } from "@loom/ui/components/popover";
import { cn } from "@loom/ui/lib/class-names";
import { Pencil } from "lucide-react";
import { useId, useState, type ComponentProps } from "react";
import { flushSync } from "react-dom";
import { isText } from "../../find/drawn-text.ts";
import { barBeside } from "../row-bars.tsx";
import { focusValue, goToValue, typedAhead } from "./from-value-to-value.ts";
import type { ValueProps } from "./row-value.tsx";
import { ValueButton } from "./value-button.tsx";
import { wideAsOneLine, wrapping } from "./wrapping.ts";

/** What a phone's keyboard offers. */
const fields: Partial<Record<PropertyType, ComponentProps<"input">["inputMode"]>> = {
  number: "decimal",
  web: "url",
};

export function TypedValue({ property, value, today, label, spot, empty, keep }: ValueProps) {
  /** What the field held when it opened; null while it is closed. */
  const [atFirst, setAtFirst] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const why = useId();
  const isNumber = property.type === "number";
  const open = () => setAtFirst(valueToEdit(property, value));
  if (atFirst === null && property.type === "web" && value !== null) {
    return (
      <WebLink
        address={String(value)}
        words={valueInWords(property, value)}
        label={label}
        spot={spot}
        change={open}
      />
    );
  }
  if (atFirst === null) {
    return (
      <ValueButton
        data-typed=""
        label={label}
        words={valueInWords(property, value, { today })}
        spot={spot}
        empty={empty}
        atEnd={isNumber}
        bar={barBeside(property, value)}
        onClick={open}
      />
    );
  }
  /** Whether the words could be kept. Untouched, they aren't: the value may have changed since. */
  const keepWords = (words: string): boolean => {
    if (words === atFirst) return true;
    const read = readTyped(property, words, today);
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
      setAtFirst(null);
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
            inputMode={fields[property.type] ?? "text"}
            enterKeyHint="done"
            autoCapitalize="none"
            defaultValue={atFirst}
            onFocus={({ target }) => {
              const typed = typedAhead(spot);
              if (!typed) return target.select();
              // The caret goes on behind it.
              target.value = typed.words;
              const { key } = typed;
              if (!key) return;
              const pressed = new KeyboardEvent("keydown", {
                key,
                bubbles: true,
                cancelable: true,
              });
              queueMicrotask(() => target.dispatchEvent(pressed));
            }}
            onChange={() => setTrouble(null)}
            onBlur={(event) => {
              if (!keepWords(event.target.value)) return;
              setAtFirst(null);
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

function WebLink({
  address,
  words,
  label,
  spot,
  change,
}: Pick<ValueProps, "label" | "spot"> & { address: string; words: string; change: () => void }) {
  return (
    <span
      data-value={spot}
      data-typed=""
      className="group/web flex min-w-0 items-center in-data-wraps:items-start rounded-md hover:bg-accent"
    >
      <a
        {...isText}
        href={address}
        target="_blank"
        rel="noreferrer"
        title={address}
        className="flex min-h-7.5 min-w-0 items-center rounded-md px-2 text-link underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring in-data-wraps:items-start in-data-wraps:py-1.25 touch:min-h-11"
      >
        <span className={cn("truncate in-[td:not([data-set])]:max-w-48", wrapping, wideAsOneLine)}>
          {words}
        </span>
      </a>
      <span className="flex opacity-0 group-focus-within/web:opacity-100 group-hover/web:opacity-100 touch:opacity-100">
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={t("databases.cell.changeOf", { cell: label })}
          title={t("databases.cell.change")}
          onClick={change}
        >
          <Pencil />
        </Button>
      </span>
    </span>
  );
}
