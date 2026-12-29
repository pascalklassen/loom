// A Property's type in its panel, and another one for it. What fits becomes that at
// once; where some values don't, it asks first, with how many and an example.

import {
  counted,
  propertyTypes,
  type Property,
  type PropertyFit,
  type PropertyType,
} from "@loom/contract";
import { kindTrouble, typeNames } from "@loom/databases";
import { Button } from "@loom/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { Picker } from "./picker.tsx";
import { changeType } from "./property-changes.ts";
import { TypeSign } from "./property-types.tsx";

export function PropertyTypeSetup({
  databaseId,
  properties,
  property,
}: {
  databaseId: string;
  properties: readonly Property[];
  property: Property;
}) {
  const queryClient = useQueryClient();
  const [changing, setChanging] = useState(false);
  const [asked, setAsked] = useState<{ type: PropertyType; fit: PropertyFit } | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const change = async (type: PropertyType, emptying = 0) => {
    setChanging(true);
    const fit = await changeType(queryClient, databaseId, property, { type, emptying });
    setChanging(false);
    setAsked(fit && { type, fit });
  };
  const over = () => {
    setAsked(null);
    row.current?.querySelector("button")?.focus();
  };
  return (
    <>
      <div ref={row} className="flex min-h-row items-center gap-2 px-1">
        <span className="w-18 shrink-0 text-muted-foreground">Type</span>
        <Picker
          label="Type"
          now={property.type}
          size="default"
          disabled={changing}
          choices={propertyTypes.map((type) => ({
            id: type,
            name: typeNames[type],
            sign: <TypeSign type={type} />,
            withheld: kindTrouble(property, type, properties),
          }))}
          onPick={(type) => void change(type)}
        />
      </div>
      {asked && (
        <Question
          {...asked}
          changing={changing}
          cancel={over}
          change={() => void change(asked.type, asked.fit.misfits).then(over)}
        />
      )}
    </>
  );
}

function Question({
  type,
  fit: { values, misfits, examples },
  changing,
  cancel,
  change,
}: {
  type: PropertyType;
  fit: PropertyFit;
  changing: boolean;
  cancel: () => void;
  change: () => void;
}) {
  const words = useId();
  const question = useRef<HTMLDivElement>(null);
  // The menu gives the focus back to the type; from there it goes on to the question.
  useEffect(() => {
    const later = requestAnimationFrame(() => question.current?.focus());
    return () => cancelAnimationFrame(later);
  }, []);
  const to = typeNames[type];
  return (
    <div
      ref={question}
      role="group"
      tabIndex={-1}
      aria-label={`Change to ${to}?`}
      aria-describedby={words}
      className="flex flex-col gap-2.5 rounded-lg bg-card p-2.5 outline-none"
    >
      <p id={words} className="wrap-anywhere">
        {misfits} of {counted(values, "value")}{" "}
        {misfits === 1 ? "doesn't fit: " : "don't fit, such as "}
        {examples.map((each) => `“${each}”`).join(" or ")}. {misfits === 1 ? "It" : "Those"} will be
        empty. The old column goes to the Trash with all its values.
      </p>
      <div className="flex flex-wrap justify-end gap-1.5">
        <Button variant="ghost" size="sm" disabled={changing} onClick={cancel}>
          Cancel
        </Button>
        <Button variant="outline" size="sm" disabled={changing} onClick={change}>
          Change to {to}
        </Button>
      </div>
    </div>
  );
}
