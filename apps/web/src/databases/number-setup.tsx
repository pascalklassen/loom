// How a Number looks, in its Property's panel: what it stands for, how many decimals it
// shows, and whether a bar stands beside it. What a row holds stays the number it is.

import { mostDecimals, numberLooks, type NumberLook, type Property } from "@loom/contract";
import { lookName, usualBar } from "@loom/databases";
import { t } from "@loom/language";
import { useQueryClient } from "@tanstack/react-query";
import { NumberAsked } from "./number-asked.tsx";
import { Picker } from "./picker.tsx";
import { changeProperty } from "./property-changes.ts";

/** As many as each number has. */
const asNeeded = "as-needed";

export function NumberSetup({ databaseId, property }: { databaseId: string; property: Property }) {
  const queryClient = useQueryClient();
  const change = (
    to: { look: NumberLook | null } | { decimals: number | null } | { bar: number | null },
  ) => void changeProperty(queryClient, databaseId, property, to);
  const { look = null, decimals, bar } = property;
  return (
    <>
      <div className="flex min-h-row items-center gap-2 px-1">
        <span className="w-18 shrink-0 text-muted-foreground">{t("databases.setup.look")}</span>
        <Picker<NumberLook | null>
          label={t("databases.setup.look")}
          now={look}
          size="default"
          choices={[
            { id: null, name: t("databases.setup.plain") },
            ...numberLooks.map((id) => ({ id, name: lookName(id) })),
          ]}
          onPick={(next) => change({ look: next })}
        />
      </div>
      <div className="flex min-h-row items-center gap-2 px-1">
        <span className="w-18 shrink-0 text-muted-foreground">{t("databases.setup.decimals")}</span>
        <Picker
          label={t("databases.setup.decimals")}
          now={decimals === undefined ? asNeeded : String(decimals)}
          size="default"
          choices={[
            { id: asNeeded, name: t("databases.setup.asNeeded") },
            ...Array.from({ length: mostDecimals + 1 }, (_, many) => ({
              id: String(many),
              name:
                many === 0
                  ? t("databases.setup.noDecimals")
                  : t("databases.holds.decimals", { count: many }),
            })),
          ]}
          onPick={(next) => change({ decimals: next === asNeeded ? null : Number(next) })}
        />
      </div>
      <div className="flex min-h-row items-start gap-2 px-1">
        <span className="flex min-h-control w-18 shrink-0 items-center text-muted-foreground touch:min-h-11">
          {t("databases.setup.bar")}
        </span>
        <Picker
          label={t("databases.setup.bar")}
          now={bar === undefined ? "none" : "full-at"}
          size="default"
          choices={[
            { id: "none", name: t("databases.setup.noBar") },
            { id: "full-at", name: t("databases.setup.fullAt") },
          ]}
          onPick={(next) => change({ bar: next === "none" ? null : usualBar(property) })}
        />
        {bar !== undefined && (
          <NumberAsked
            label={t("databases.setup.fullAt")}
            size="default"
            property={property}
            value={bar}
            faultOf={(value) => (value > 0 ? null : t("databases.setup.overZero"))}
            keep={(value) => change({ bar: value })}
          />
        )}
      </div>
    </>
  );
}
