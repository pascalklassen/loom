// The line over the rows of a group: a press folds them away and brings them back. It
// has the group's name and how many rows it has, and takes rows that are dragged to it.

import { valueOfNew, type NamedGroup } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { ChevronRight, Plus } from "lucide-react";
import { notText } from "../find/drawn-text.ts";
import { columnMark } from "./use-card-moves.ts";
import type { RowGroup, RowGroups } from "./use-row-groups.ts";
import { OptionTag } from "./values/option-tag.tsx";
import type { ViewHandle } from "./view-changes.ts";

/** What a table and a list do with their groups, besides moving rows. */
export interface GroupActs {
  /** Starts a new row in this group; null where the Database takes none. */
  startIn: ((group: string, from: HTMLElement) => void) | null;
}

export function GroupName({
  group: { id, name, option, isFolded, fitting },
  isOver,
  view,
  change,
}: ViewHandle & { group: RowGroup; isOver: boolean }) {
  return (
    <button
      type="button"
      {...columnMark(id)}
      aria-expanded={!isFolded}
      title={name}
      onClick={() =>
        change({
          folded: isFolded ? view.folded.filter((each) => each !== id) : [...view.folded, id],
        })
      }
      className={cn(
        "flex min-h-8 max-w-full min-w-0 items-center gap-1.5 rounded-md pr-2 pl-0.5 font-medium text-strong outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11",
        isOver && "bg-chosen",
      )}
    >
      <ChevronRight
        aria-hidden
        className={cn(
          "size-4 shrink-0 text-muted-foreground transition-transform",
          !isFolded && "rotate-90",
        )}
      />
      {option ? <OptionTag option={option} /> : <span className="truncate">{name}</span>}
      <span {...notText} className="text-xs font-normal text-muted-foreground tabular-nums">
        {" "}
        {fitting.length}
        <span className="sr-only">
          {" "}
          {t("databases.view.countOfRows", { count: fitting.length })}
        </span>
      </span>
    </button>
  );
}

/** What a Formula gives can't be put into a row, so none is made in a group of those. */
export const canStartIn = ({ from }: Pick<RowGroups, "from">, group: NamedGroup): boolean =>
  valueOfNew(from, group, group.id) !== undefined;

export const NewInGroup = ({
  group: { id, name },
  startIn,
}: {
  group: Pick<RowGroup, "id" | "name">;
  startIn: NonNullable<GroupActs["startIn"]>;
}) => (
  <span className="flex min-h-8 items-center justify-end opacity-0 group-focus-within/head:opacity-100 group-hover/head:opacity-100 touch:opacity-100">
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={t("shell.newIn", { place: name })}
      title={t("shell.newIn", { place: name })}
      onClick={(event) => startIn(id, event.currentTarget)}
    >
      <Plus />
    </Button>
  </span>
);
