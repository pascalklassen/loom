// What a new row is asked for, in Quick note and by a button in a Page: one field for each
// Property. What can't be read stays as it was typed, with the reason under it.

import {
  maxPageTitle,
  titleColumn,
  type Day,
  type Property,
  type QuickValue,
} from "@loom/contract";
import { optionsOf, valueInWords } from "@loom/databases";
import { t } from "@loom/language";
import { Checkbox } from "@loom/ui/components/checkbox";
import { Input } from "@loom/ui/components/input";
import { cn } from "@loom/ui/lib/class-names";
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { Picker } from "../databases/picker.tsx";
import { DayButton } from "./day-button.tsx";
import { troubleIn } from "./row-values.ts";

interface Fields {
  today: Day;
  disabled: boolean;
  /** Says of each what can't be read, also where the person hasn't left it yet. */
  areChecked: boolean;
  /** What stands in its field. */
  valueOf: (property: Property) => QuickValue;
  keep: (value: QuickValue) => void;
}

export function RowFields({
  asks,
  className,
  ...fields
}: Fields & { asks: readonly Property[]; className?: string }) {
  return (
    <div
      role="group"
      aria-label={t("things.properties")}
      className={cn(
        "grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start gap-x-3 gap-y-1.5",
        className,
      )}
      onKeyDown={goOn}
    >
      {asks.map((property) => (
        <RowField key={property.id} property={property} {...fields} />
      ))}
    </div>
  );
}

/** A field that is typed in. A Checkbox in a form has an input too, which nobody sees. */
export const typedInField = "input:not([aria-hidden])";

/** Enter goes on to the next one that is typed in; in the last one it saves, as in any form. */
function goOn(event: KeyboardEvent<HTMLElement>): void {
  const { key, target, currentTarget, nativeEvent } = event;
  if (key !== "Enter" || event.ctrlKey || event.metaKey || nativeEvent.isComposing) return;
  if (!(target instanceof HTMLInputElement)) return;
  const typedIn = [...currentTarget.querySelectorAll<HTMLElement>(typedInField)];
  const next = typedIn[typedIn.indexOf(target) + 1];
  if (!next) return;
  event.preventDefault();
  next.focus();
}

function RowField({
  property,
  today,
  disabled,
  areChecked,
  valueOf,
  keep: keepValue,
}: Fields & { property: Property }) {
  const value = valueOf(property);
  const [isLeft, setIsLeft] = useState(false);
  const [label, why] = [useId(), useId()];
  const trouble = isLeft || areChecked ? troubleIn(property, value, today) : null;
  const { id, name, type } = property;
  const keep = (words: string, option?: string) =>
    keepValue({ property: id, name, words, ...(option === undefined ? {} : { option }) });

  const field = (): ReactNode => {
    switch (type) {
      case "checkbox":
        return (
          <Checkbox
            aria-label={name}
            className="my-1.5 touch:my-3.5"
            checked={value.words !== ""}
            disabled={disabled}
            onCheckedChange={(isOn) => keep(isOn ? "Yes" : "")}
          />
        );
      case "date":
        return (
          <DayButton
            property={property}
            day={value.words || null}
            today={today}
            disabled={disabled}
            keep={(day) => keep(day ?? "")}
          />
        );
      case "choice":
      case "status":
        return (
          <Picker
            label={name}
            now={value.option ?? null}
            words={value.words || t("common.none")}
            disabled={disabled}
            choices={[
              // A row always has a status, the first one where nobody picks.
              ...(type === "status" && value.option !== undefined
                ? []
                : [{ id: null, name: t("common.none") }]),
              ...optionsOf(property).map((option) => ({ id: option.id, name: option.name })),
            ]}
            onPick={(picked) =>
              keep(
                optionsOf(property).find((each) => each.id === picked)?.name ?? "",
                picked ?? undefined,
              )
            }
          />
        );
      default:
        return (
          <Input
            aria-labelledby={label}
            aria-invalid={trouble !== null || undefined}
            aria-describedby={trouble === null ? undefined : why}
            className="h-7 touch:h-11"
            autoComplete="off"
            {...(id === titleColumn
              ? { maxLength: maxPageTitle, placeholder: t("common.untitled") }
              : {})}
            {...(type === "number"
              ? { inputMode: "decimal", placeholder: valueInWords(property, 0) }
              : {})}
            readOnly={disabled}
            value={value.words}
            onChange={({ target }) => {
              keep(target.value);
              setIsLeft(false);
            }}
            onBlur={() => setIsLeft(true)}
          />
        );
    }
  };
  return (
    <>
      <span
        id={label}
        className="truncate py-1 text-row text-muted-foreground touch:py-3"
        title={name}
      >
        {name}
      </span>
      <div className="flex min-w-0 flex-col items-start gap-1">
        {field()}
        {trouble !== null && (
          <span id={why} role="alert" className="text-row wrap-anywhere text-destructive">
            {trouble}
          </span>
        )}
      </div>
    </>
  );
}
