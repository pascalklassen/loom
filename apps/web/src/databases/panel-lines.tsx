// The lines of a panel that names Properties, one on each: a View's conditions and its
// sorting, and what a Button sets. Each has its Property's name, what is asked of it and an
// X. One whose Property is gone says so and is skipped, and the Property comes back from there.

import type { Property } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { flushSync } from "react-dom";
import { restore, useRestoring } from "../trash/deleting.ts";
import type { OpenDatabase } from "./database-query.ts";
import { TypeSign } from "./property-types.tsx";

/** A Property as a line can be added for it. */
export const signed = ({ id, name, type }: Property) => ({
  id,
  name,
  sign: <TypeSign type={type} />,
});

export const Line = ({
  name,
  dropLabel,
  drop,
  children,
}: {
  name: string;
  /** What its X does: "Stop sorting by Hours". */
  dropLabel: string;
  drop: () => void;
  children: ReactNode;
}) => (
  <OpenLine name={name} end={<Drop label={dropLabel} drop={drop} />}>
    {children}
  </OpenLine>
);

/** The same with something else at its ends: one that is put in order has a handle and a menu. */
export function OpenLine({
  name,
  start,
  end,
  isDragged = false,
  children,
  ...props
}: Omit<ComponentProps<"li">, "className"> & {
  name: string;
  start?: ReactNode;
  end: ReactNode;
  isDragged?: boolean;
}) {
  return (
    <li {...props} className={cn("relative flex items-start gap-1.5", isDragged && "opacity-50")}>
      {start}
      <div className="flex min-w-0 flex-1 flex-wrap items-start gap-1.5">
        {/* On a phone what is asked of it stands together under the name. */}
        <span className="flex min-h-control-sm max-w-full min-w-16 items-center px-1 font-medium text-strong max-md:-mb-1.5 max-md:basis-full touch:min-h-11">
          <span className="truncate">{name}</span>
        </span>
        {children}
      </div>
      {end}
    </li>
  );
}

/** The focus goes on to the X of the line after it, or to what adds another. */
export function Drop({ label, drop }: { label: string; drop: () => void }) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      data-drop=""
      onClick={({ currentTarget }) => {
        const panel = currentTarget.closest("[data-slot=panel]")!;
        const all = () => [...panel.querySelectorAll<HTMLElement>("[data-drop]")];
        const at = all().indexOf(currentTarget);
        flushSync(drop);
        (all()[at] ?? panel.querySelector<HTMLElement>("[data-add]"))?.focus();
      }}
    >
      <X />
    </Button>
  );
}

/** The id of what a line names, while that is in the Trash; null when it isn't. */
export const inTrash = (
  { properties }: OpenDatabase["setup"],
  { property }: { property: string },
) => (properties.some(({ id, deleted }) => id === property && deleted) ? property : null);

/** A line that counts for nothing now, and why, with the way back if there is one. */
export function Skipped({
  skipped: { name, why },
  dropLabel = t("databases.lines.removeAsked", { property: name }),
  drop,
  inTrash: propertyId,
}: {
  skipped: { name: string; why: string };
  dropLabel?: string;
  drop: () => void;
  inTrash: string | null;
}) {
  return (
    <li className="flex items-start gap-1.5">
      <p className="min-w-0 flex-1 px-1 py-1 text-muted-foreground touch:py-3">
        <span className="font-medium text-strong">{name}</span> {why}
      </p>
      {propertyId && <Restore name={name} propertyId={propertyId} />}
      <Drop label={dropLabel} drop={drop} />
    </li>
  );
}

/** Has a Property back from the Trash, where a line names it. */
export function Restore({ name, propertyId }: { name: string; propertyId: string }) {
  const queryClient = useQueryClient();
  const restoring = useRestoring(propertyId);
  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={t("databases.setup.restore", { name })}
      disabled={restoring}
      onClick={() => void restore(queryClient, propertyId)}
    >
      {t("trash.restore")}
    </Button>
  );
}
