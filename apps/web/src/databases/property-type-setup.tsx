// A Property's type in its panel, and another one for it. What fits becomes that at
// once; where some values don't, it asks first, with how many and an example.

import { propertyTypes, type Property, type PropertyFit, type PropertyType } from "@loom/contract";
import { kindTrouble, typeName } from "@loom/databases";
import { t } from "@loom/language";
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
        <span className="w-18 shrink-0 text-muted-foreground">{t("databases.setup.type")}</span>
        <Picker
          label={t("databases.setup.type")}
          now={property.type}
          size="default"
          disabled={changing}
          choices={propertyTypes.map((type) => ({
            id: type,
            name: typeName(type),
            sign: <TypeSign type={type} />,
            withheld: kindTrouble(property, type, properties),
          }))}
          onPick={(type) => void change(type)}
        />
      </div>
      {asked && (
        <AskFirst
          label={t("databases.setup.askChangeTo", { type: typeName(asked.type) })}
          goOn={t("databases.setup.changeTo", { type: typeName(asked.type) })}
          waiting={changing}
          cancel={over}
          change={() => void change(asked.type, asked.fit.misfits).then(over)}
        >
          <p>
            {misfitsInWords(asked.fit)}{" "}
            {t("databases.setup.oldToTrash", { count: asked.fit.misfits })}
          </p>
        </AskFirst>
      )}
    </>
  );
}
