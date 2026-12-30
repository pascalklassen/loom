// What Quick note asks for a row beside its title: one field for each Property its Database
// asks for. What can't be read stays as it was typed, with the reason under it.

import type { Day, Property } from "@loom/contract";
import { optionsOf, valueInWords } from "@loom/databases";
import { t } from "@loom/language";
import { Checkbox } from "@loom/ui/components/checkbox";
import { Input } from "@loom/ui/components/input";
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { Picker } from "../databases/picker.tsx";
import { DayButton } from "./day-button.tsx";
import { useQuickNote } from "./quick-note-store.ts";
import { standsIn, troubleIn } from "./row-values.ts";

export function RowFields({
  asks,
  today,
  disabled,
  areChecked,
}: {
  asks: readonly Property[];
  today: Day;
  disabled: boolean;
  /** Says of each what can't be read, also where the person hasn't left it yet. */
  areChecked: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={t("things.properties")}
      className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start gap-x-3 gap-y-1.5 px-4 pt-0.5 pb-2.5"
      onKeyDown={goOn}
    >
      {asks.map((property) => (
        <RowField key={property.id} {...{ property, today, disabled, areChecked }} />
      ))}
    </div>
  );
}

/** Enter goes on to the next one that is typed in; in the last one it saves, as in any form. */
function goOn(event: KeyboardEvent<HTMLElement>): void {
  const { key, target, currentTarget, nativeEvent } = event;
  if (key !== "Enter" || event.ctrlKey || event.metaKey || nativeEvent.isComposing) return;
  if (!(target instanceof HTMLInputElement)) return;
  const typedIn = [...currentTarget.querySelectorAll("input")];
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
}: {
  property: Property;
  today: Day;
  disabled: boolean;
  areChecked: boolean;
}) {
  const value = standsIn(
    useQuickNote(({ values }) => values),
    property,
    today,
  );
  const [isLeft, setIsLeft] = useState(false);
  const [label, why] = [useId(), useId()];
  const trouble = isLeft || areChecked ? troubleIn(property, value, today) : null;
  const { id, name, type } = property;
  const keep = (words: string, option?: string) =>
    useQuickNote.setState(({ values, outcome }) => ({
      values: {
        ...values,
        [id]: { property: id, name, words, ...(option === undefined ? {} : { option }) },
      },
      ...(outcome?.kind === "saved" ? { outcome: null } : {}),
    }));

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
              { id: null, name: t("common.none") },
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
