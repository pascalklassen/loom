// A Property's type in its panel, and another one for it. What fits becomes that at
// once; where some values don't, it asks first, with how many and an example.

import { propertyTypes, type Property, type PropertyFit, type PropertyType } from "@loom/contract";
import { kindTrouble, typeNames } from "@loom/databases";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { AskFirst, misfitsInWords } from "./ask-first.tsx";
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
        <AskFirst
          label={`Change to ${typeNames[asked.type]}?`}
          goOn={`Change to ${typeNames[asked.type]}`}
          waiting={changing}
          cancel={over}
          change={() => void change(asked.type, asked.fit.misfits).then(over)}
        >
          <p>
            {misfitsInWords(asked.fit)} {asked.fit.misfits === 1 ? "It" : "Those"} will be empty.
            The old Property goes to the Trash with all its values.
          </p>
        </AskFirst>
      )}
    </>
  );
}
