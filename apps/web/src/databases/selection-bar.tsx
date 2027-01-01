// The bar over a table or a list while rows of it are picked: how many, and what is done
// with all of them in one act, which one Undo takes back.

import type { Page, Property, StoredValue } from "@loom/contract";
import { isSettable, isWorkedOut, newSet, propertiesOf, sameValue } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { Panel } from "@loom/ui/components/panel";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, FolderInput, Trash2 } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { askWhereToWithAll } from "../pages/move-page-store.ts";
import { usePages } from "../pages/pages-query.ts";
import { did, useToday, type OpenDatabase } from "./database-query.ts";
import { setRows } from "./row-changes.ts";
import { BarLine, FloatingBar } from "./floating-bar.tsx";
import { titleIn } from "./new-row.tsx";
import { TypeSign } from "./property-types.tsx";
import { openValue, valueSpot, valuesTogether } from "./values/from-value-to-value.ts";
import { ways } from "./values/row-value.tsx";

export function SelectionBar({
  database,
  databaseId,
  viewId,
  picked,
  most,
  pickAll,
  clear,
  remove,
}: {
  database: OpenDatabase;
  databaseId: string;
  viewId: string;
  picked: readonly Page[];
  /** How many can be picked. */
  most: number;
  pickAll: () => void;
  clear: () => void;
  /** Deletes them. */
  remove: () => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const change = useRef<HTMLButtonElement>(null);
  const [changed, setChanged] = useState<Property | null>(null);
  /** Picked in the menu, which hands the focus on once it is closed. */
  const next = useRef<Property | null>(null);
  const properties = propertiesOf(database.setup).filter(isSettable);
  const count = picked.length;
  return (
    <FloatingBar
      ref={bar}
      label={t("databases.selected.bar")}
      count={t("databases.selected.count", { count })}
      clear={clear}
    >
      {count < most && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            pickAll();
            // It goes, and Esc and Tab go on from here.
            bar.current?.focus();
          }}
        >
          {t("databases.selected.all", { count: most })}
        </Button>
      )}
      <BarLine />
      {properties.length > 0 && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button ref={change} variant="ghost" size="sm">
              {t("databases.selected.change")}
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="max-w-72"
            onCloseAutoFocus={(event) => {
              if (!next.current) return;
              event.preventDefault();
              setChanged(next.current);
              next.current = null;
            }}
          >
            {properties.map((property) => (
              <DropdownMenuItem key={property.id} onSelect={() => void (next.current = property)}>
                <TypeSign type={property.type} />
                <span className="truncate">{property.name}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => askWhereToWithAll(picked.map(({ id }) => id))}
      >
        <FolderInput />
        <span className="max-sm:sr-only">{t("shell.moveTo")}</span>
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          focusBeside(viewId, picked);
          remove();
        }}
      >
        <Trash2 />
        <span className="max-sm:sr-only">{t("shell.delete")}</span>
      </Button>
      {changed && (
        <ChangeInAll
          key={changed.id}
          property={changed}
          databaseId={databaseId}
          valuesOf={database.valuesOf}
          rows={picked}
          at={change.current!}
          close={() => flushSync(() => setChanged(null))}
        />
      )}
    </FloatingBar>
  );
}

/** Hands the focus on to the row after the last of them, or else the one before, as they are about to go. */
function focusBeside(viewId: string, going: readonly Page[]): void {
  const ids = new Set(going.map(({ id }) => id));
  const drawn = document.querySelectorAll<HTMLElement>(`[data-view-frame="${viewId}"] [data-row]`);
  const order = [...drawn].map(({ dataset }) => dataset["row"]!);
  const last = order.findLastIndex((id) => ids.has(id));
  const next = order[last + 1] ?? order.findLast((id) => !ids.has(id));
  if (next) titleIn(viewId, next)?.focus({ preventScroll: true });
}

const isSame = (one: StoredValue | null, other: StoredValue | null) =>
  one === null || other === null ? one === other : sameValue(one, other);

/** One value for all of them, by the way its type is filled in anywhere else. */
function ChangeInAll({
  property,
  databaseId,
  valuesOf,
  rows,
  at,
  close,
}: {
  property: Property;
  databaseId: string;
  valuesOf: OpenDatabase["valuesOf"];
  rows: readonly Page[];
  at: HTMLElement;
  close: () => void;
}) {
  const queryClient = useQueryClient();
  const today = useToday();
  const database = usePages()?.find(({ id }) => id === databaseId);
  const isTicked = property.type === "checkbox";
  const held = rows.map(({ id }) => valuesOf(id)[property.id] ?? (isTicked ? false : null));
  const differ = held.some((each) => !isSame(each, held[0]!));
  const [value, setValue] = useState<StoredValue | null>(() => {
    // What they all hold, or for one that is only ticked what is most likely meant.
    if (!differ && !(isTicked && !held[0])) return held[0]!;
    const { to } = newSet(property);
    return isTicked && !isWorkedOut(to) ? to : null;
  });
  const [isPicked, setIsPicked] = useState(isTicked);
  const now = useRef(value);
  const go = useRef<HTMLButtonElement>(null);
  const spot = valueSpot("all", property.id);
  const takesOne = !["tags", "pages", "files"].includes(property.type);
  if (!database || !today) return null;
  const Way = ways[property.type];
  const count = rows.length;
  const goOn = () => go.current?.focus();
  const empties = value === null && !isTicked;
  const canBeEmptied = !isTicked && property.type !== "status";
  const changes = isPicked && held.some((each) => !isSame(each, value));
  const apply = async (to: StoredValue | null) => {
    close();
    const answer = await setRows(
      queryClient,
      databaseId,
      rows.map(({ id }) => ({ page: id, values: { [property.id]: to } })),
      t("databases.failed.change", { name: property.name }),
    );
    if (!answer || answer.changes.length === 0) return;
    did(
      queryClient,
      t("databases.selected.changed", { count, property: property.name }),
      answer.changes,
      { along: answer.along },
    );
  };
  return (
    <Panel open anchor={at} title={property.name} onClose={close}>
      <div {...valuesTogether} className="rounded-lg border border-field-line bg-field">
        <Way
          row={database}
          property={property}
          value={value}
          failure={undefined}
          today={today}
          label={t("databases.selected.value", { count, property: property.name })}
          spot={spot}
          empty={t(differ && !isPicked ? "databases.selected.differ" : "databases.cell.empty")}
          keep={(next) => {
            now.current = next;
            setValue(next);
            setIsPicked(true);
            if (!takesOne) return;
            // Before the next key, which can be Enter again. A list gives the focus back as it closes.
            queueMicrotask(goOn);
            setTimeout(goOn);
          }}
          inSetup={{ now: () => now.current }}
        />
        <OpensValue spot={spot} />
      </div>
      <Button
        ref={go}
        disabled={!changes || (empties && !canBeEmptied)}
        onClick={() => void apply(now.current)}
      >
        {t(empties && isPicked ? "databases.selected.emptyIn" : "databases.selected.changeIn", {
          count,
        })}
      </Button>
      {canBeEmptied && !(empties && isPicked) && held.some((each) => each !== null) && (
        <Button variant="ghost" onClick={() => void apply(null)}>
          {t("databases.selected.emptyIn", { count })}
        </Button>
      )}
    </Panel>
  );
}

/** In the panel, which is there a moment after what opens it: a Text or a Number is typed right away. */
function OpensValue({ spot }: { spot: string }) {
  useLayoutEffect(() => openValue(spot), [spot]);
  return null;
}
