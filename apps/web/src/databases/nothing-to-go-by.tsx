// A board that has no columns, a calendar that has no days, or a chart with nothing along
// it: its Database has no Property that could give that, or the one that did was deleted. It offers those there are, or to
// add one.

import type { DatabaseSetup, Property, PropertyType } from "@loom/contract";
import { columnProperties, dayProperties, groupProperties, newGroups } from "@loom/databases";
import { t } from "@loom/language";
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
    needs: "boardNeeds",
    offered: columnProperties,
    toAdd: [
      ["status", "addStatus"],
      ["choice", "addChoice"],
    ],
  },
  calendar: {
    setting: "on",
    needs: "calendarNeeds",
    offered: dayProperties,
    toAdd: [["date", "addDate"]],
  },
  timeline: {
    setting: "on",
    needs: "timelineNeeds",
    offered: dayProperties,
    toAdd: [["date", "addDate"]],
  },
  chart: {
    setting: "groups",
    needs: "chartNeeds",
    offered: groupProperties,
    toAdd: [
      ["date", "addDate"],
      ["choice", "addChoice"],
    ],
  },
} as const satisfies Record<
  string,
  {
    setting: "by" | "on" | "groups";
    needs: `${"board" | "calendar" | "timeline" | "chart"}Needs`;
    offered: (setup: DatabaseSetup) => Property[];
    toAdd: readonly (readonly [PropertyType, "addStatus" | "addChoice" | "addDate"])[];
  }
>;

const became = ({ type, deleted }: Property): string => {
  if (deleted) return t("databases.view.nothing.deleted");
  return t(
    type === "formula" ? "databases.view.nothing.givesNone" : "databases.view.nothing.anotherType",
  );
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
  const { setting, needs, offered, toAdd } = layouts[layout];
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
        {lost
          ? t(`databases.view.nothing.${layout}`, { property: lost.name, became: became(lost) })
          : t(`databases.view.nothing.${needs}`)}
      </p>
      {!onlyToRead && (
        <div className="flex flex-wrap gap-2">
          {lost?.deleted && (
            <Button
              variant="outline"
              disabled={restoring}
              onClick={() => void restore(queryClient, lost.id)}
            >
              {t("databases.setup.restore", { name: lost.name })}
            </Button>
          )}
          {others.map((property) => (
            <Button key={property.id} variant="outline" onClick={() => change(goingBy(property))}>
              {t("databases.view.nothing.use", { property: property.name })}
            </Button>
          ))}
          {others.length === 0 &&
            toAdd.map(([type, label]) => (
              <Button key={type} variant="outline" disabled={adding} onClick={() => void add(type)}>
                <Plus />
                {t(`databases.view.nothing.${label}`)}
              </Button>
            ))}
        </div>
      )}
    </div>
  );
}
