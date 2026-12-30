// A board that has no columns, a calendar that has no days, or a chart with nothing along
// it: its Database has no Property that could give that, or the one that did was deleted. It offers those there are, or to
// add one.

import type { DatabaseSetup, Property, PropertyType } from "@loom/contract";
import { columnProperties, dayProperties, groupProperties, newGroups } from "@loom/databases";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { use, useState } from "react";
import { restore, useRestoring } from "../trash/deleting.ts";
import type { OpenDatabase } from "./database-query.ts";
import { OnlyToRead } from "./only-to-read.ts";
import { addProperty } from "./property-changes.ts";
import type { ViewHandle } from "./view-changes.ts";

const layouts = {
  board: {
    setting: "by",
    took: "This board took its columns from",
    needs: "A board needs a Status or a Choice for its columns.",
    offered: columnProperties,
    toAdd: [
      ["status", "Add a Status"],
      ["choice", "Add a Choice"],
    ],
  },
  calendar: {
    setting: "on",
    took: "This calendar took its days from",
    needs: "A calendar needs a Date for its days.",
    offered: dayProperties,
    toAdd: [["date", "Add a Date"]],
  },
  chart: {
    setting: "groups",
    took: "This chart went by",
    needs: "A chart needs a Date, a Status, a Choice or a Checkbox to stand along it.",
    offered: groupProperties,
    toAdd: [
      ["date", "Add a Date"],
      ["choice", "Add a Choice"],
    ],
  },
} as const satisfies Record<
  string,
  {
    setting: "by" | "on" | "groups";
    took: string;
    needs: string;
    offered: (setup: DatabaseSetup) => Property[];
    toAdd: readonly (readonly [PropertyType, string])[];
  }
>;

const became = ({ type, deleted }: Property): string => {
  if (deleted) return "was deleted";
  return type === "formula" ? "doesn't give one now" : "is of another type now";
};

export function NothingToGoBy({
  layout,
  databaseId,
  setup,
  view,
  change,
  lost,
  narrow,
  onAdded,
}: ViewHandle &
  Pick<OpenDatabase, "setup"> & {
    layout: keyof typeof layouts;
    databaseId: string;
    /** What it went by: deleted, or of another type now. */
    lost: Property | null;
    /** Where there is little room, nothing stands further in than the edge. */
    narrow: boolean;
    /** One was added, which may want setting up. */
    onAdded?: (property: Property) => void;
  }) {
  const queryClient = useQueryClient();
  const onlyToRead = use(OnlyToRead);
  const [adding, setAdding] = useState(false);
  const { setting, took, needs, offered, toAdd } = layouts[layout];
  const others = offered(setup);
  const restoring = useRestoring(lost?.id ?? "");
  const goingBy = (property: Property) =>
    setting === "groups" ? { groups: newGroups(property) } : { [setting]: property.id };
  const add = async (type: PropertyType) => {
    setAdding(true);
    // A View in a Page's text is no part of the Database's act (`NewProperty` too).
    const isItsOwn = setup.views.some(({ id }) => id === view.id);
    const made = await addProperty(queryClient, databaseId, {
      name: "",
      type,
      view: isItsOwn ? view : undefined,
    });
    setAdding(false);
    if (!made) return;
    const { property } = made;
    change({
      ...goingBy(property),
      ...(isItsOwn ? {} : { column: { id: property.id, shown: true } }),
    });
    onAdded?.(property);
  };
  return (
    <div className={cn("flex flex-col items-start gap-3 py-4 text-row", !narrow && "px-2")}>
      <p className="text-muted-foreground">
        {lost ? `${took} ${lost.name}, which ${became(lost)}.` : needs}
      </p>
      {!onlyToRead && (
        <div className="flex flex-wrap gap-2">
          {lost?.deleted && (
            <Button
              variant="outline"
              disabled={restoring}
              onClick={() => void restore(queryClient, lost.id)}
            >
              Restore {lost.name}
            </Button>
          )}
          {others.map((property) => (
            <Button key={property.id} variant="outline" onClick={() => change(goingBy(property))}>
              Use {property.name}
            </Button>
          ))}
          {others.length === 0 &&
            toAdd.map(([type, label]) => (
              <Button key={type} variant="outline" disabled={adding} onClick={() => void add(type)}>
                <Plus />
                {label}
              </Button>
            ))}
        </div>
      )}
    </div>
  );
}
