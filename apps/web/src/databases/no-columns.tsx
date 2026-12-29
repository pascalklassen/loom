// A board that has no columns: its Database has no Status and no Choice, or the one they
// came from was deleted. It offers those there are, or to add one.

import type { Property, PropertyType } from "@loom/contract";
import { columnProperties } from "@loom/databases";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { use, useState } from "react";
import type { OpenDatabase } from "./database-query.ts";
import { OnlyToRead } from "./only-to-read.ts";
import { addProperty } from "./property-changes.ts";
import type { ViewHandle } from "./view-changes.ts";

export function NoColumns({
  databaseId,
  setup,
  view,
  change,
  lost,
  narrow,
  restore,
  onAdded,
}: ViewHandle &
  Pick<OpenDatabase, "setup"> & {
    databaseId: string;
    /** What its columns came from: deleted, or of another type now. */
    lost: Property | null;
    /** Where a board shows one column, nothing stands further in than its edge. */
    narrow: boolean;
    /**
     * Takes a deleted Property out of the Trash. #89 brings that: given here, by
     * view-frame.tsx, it is offered first. The View still names the Property, so its
     * columns are back with it.
     */
    restore?: (property: Property) => void;
    /** One was added for the columns, which may want values. */
    onAdded: (property: Property) => void;
  }) {
  const queryClient = useQueryClient();
  const onlyToRead = use(OnlyToRead);
  const [adding, setAdding] = useState(false);
  const others = columnProperties(setup);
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
    change({ by: made.id, ...(isItsOwn ? {} : { shown: [...view.shown, made.id] }) });
    onAdded(made);
  };
  return (
    <div className={cn("flex flex-col items-start gap-3 py-4 text-row", !narrow && "px-2")}>
      <p className="text-muted-foreground">
        {lost
          ? `This board took its columns from ${lost.name}, which ${lost.deleted ? "was deleted" : "is of another type now"}.`
          : "A board needs a Status or a Choice for its columns."}
      </p>
      {!onlyToRead && (
        <div className="flex flex-wrap gap-2">
          {lost?.deleted && restore && (
            <Button variant="outline" onClick={() => restore(lost)}>
              Restore {lost.name}
            </Button>
          )}
          {others.map((property) => (
            <Button key={property.id} variant="outline" onClick={() => change({ by: property.id })}>
              Use {property.name}
            </Button>
          ))}
          {others.length === 0 &&
            (
              [
                ["status", "Add a Status"],
                ["choice", "Add a Choice"],
              ] as const
            ).map(([type, label]) => (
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
