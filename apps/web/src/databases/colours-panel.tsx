// "Colours" in a View's "…": the rules that give its rows a colour, each a condition as in
// its filter. The first that is true for a row counts, so the lines have an order: by
// dragging, by Alt+↑ and Alt+↓, or by a line's own "…".

import { rowColours, type RowColour, type ViewColour } from "@loom/contract";
import { colourName, isAskable, newCondition, propertiesOf, skippedBecause } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { Panel } from "@loom/ui/components/panel";
import { cn } from "@loom/ui/lib/class-names";
import { touchSized } from "@loom/ui/lib/touch";
import { Ellipsis, GripVertical } from "lucide-react";
import { useRef } from "react";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { TreeDropdownItems } from "../shell/tree-menu.tsx";
import { ConditionAsked } from "./condition-asked.tsx";
import type { OpenDatabase } from "./database-query.ts";
import { inTrash, OpenLine, Restore, signed } from "./panel-lines.tsx";
import { AddFrom, Picker } from "./picker.tsx";
import { colouredCard } from "./row-colours.ts";
import { DropLine, inFrontOf, stepped, useDragOrder, useFocusAfter } from "./use-drag-order.tsx";
import type { ViewHandle } from "./view-changes.ts";

const platform = detectPlatform();

type Of = ViewHandle & Pick<OpenDatabase, "setup"> & { inPage: boolean };

export function ColoursPanel({
  at,
  close,
  ...of
}: Of & {
  /** Null while it is shut. */
  at: HTMLElement | null;
  close: () => void;
}) {
  return (
    <Panel
      open={at !== null}
      anchor={at}
      title={t("databases.view.colors")}
      kind="lines"
      onClose={close}
    >
      <Colours {...of} />
    </Panel>
  );
}

const swatches = rowColours.map((id) => ({
  id,
  name: colourName(id),
  sign: (
    <span
      aria-hidden
      className={cn(
        "flex size-5 shrink-0 items-center justify-center rounded-md border bg-background text-xs text-strong",
        // Faint is its words alone, as in the row.
        id === "faint" ? "border-transparent bg-transparent" : "border-foreground/30",
        colouredCard[id],
      )}
    >
      a
    </span>
  ),
}));

/** Another colour than the last rule has. */
const afterThat = (last: RowColour | undefined) =>
  rowColours[last ? (rowColours.indexOf(last) + 1) % rowColours.length : 0]!;

/** What of a line can have the focus. */
const partsOf = (line: Element | undefined) => [
  ...(line?.querySelectorAll<HTMLElement>("button, input") ?? []),
];

function Colours({ setup, view, change, inPage }: Of) {
  const { colours } = view;
  const list = useRef<HTMLUListElement>(null);
  const askable = propertiesOf(setup).filter(isAskable);
  const set = (next: ViewColour[]) => change({ colours: next });
  // A rule has no name of its own, so its place is what it goes by.
  const ids = colours.map((_, index) => String(index));
  const focusAfter = useFocusAfter(colours.map((each) => JSON.stringify(each)));
  const place = (id: string, before: string | null) =>
    set(inFrontOf(ids, id, before).map((each) => colours[Number(each)]!));
  const order = useDragOrder({ ids, place });
  /** What has the focus in the line keeps it, there where the line goes. */
  const step = (id: string, by: 1 | -1) => {
    const before = stepped(ids, id, by);
    if (before === undefined) return;
    const lines = list.current!.children;
    const at = partsOf(lines[Number(id)]).findIndex((part) => part === document.activeElement);
    focusAfter(() => partsOf(lines[Number(id) + by]).at(at));
    place(id, before);
  };
  const drop = (index: number) => {
    focusAfter(() => {
      const lines = list.current?.children;
      return (lines?.[index] ?? lines?.[index - 1])?.querySelector<HTMLElement>("[data-more]");
    });
    set(colours.toSpliced(index, 1));
  };

  return (
    <>
      {colours.length > 0 && (
        <ul ref={list} aria-label={t("databases.lines.rules")} className="flex flex-col gap-2">
          {colours.map((rule, index) => {
            const id = String(index);
            const skipped = skippedBecause(setup, rule);
            const property = askable.find((each) => each.id === rule.property);
            const name = skipped?.name ?? property!.name;
            const deleted = inTrash(setup, rule);
            const { colour, ...asked } = rule;
            return (
              <OpenLine
                key={id}
                name={name}
                {...order.target(id)}
                isDragged={order.isDragged(id)}
                onKeyDownCapture={(event) => {
                  const by = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
                  if (!event.altKey || !by) return;
                  event.preventDefault();
                  event.stopPropagation();
                  step(id, by);
                }}
                start={
                  <>
                    <DropLine edge={order.lineAt(id)} />
                    <span
                      aria-hidden
                      {...order.source(id)}
                      draggable={!touchSized()}
                      className="-ml-1 flex h-control-sm w-4 shrink-0 cursor-grab items-center justify-center text-muted-foreground touch:hidden"
                    >
                      <GripVertical className="size-3.5" />
                    </span>
                  </>
                }
                end={
                  <>
                    {deleted && <Restore name={name} propertyId={deleted} />}
                    <Picker<RowColour>
                      bySign
                      label={t("databases.lines.rule", { property: name })}
                      now={colour}
                      choices={swatches}
                      onPick={(next) => set(colours.with(index, { ...rule, colour: next }))}
                    />
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          data-more=""
                          aria-label={t("databases.lines.moreForRule", { property: name })}
                        >
                          <Ellipsis />
                        </Button>
                      </DropdownMenuTrigger>
                      <TreeDropdownItems
                        items={[
                          {
                            label: t("shell.moveUp"),
                            keys: formatChord("Alt+ArrowUp", platform),
                            withheld: index === 0 ? t("databases.view.first") : null,
                            run: () => step(id, -1),
                          },
                          {
                            label: t("shell.moveDown"),
                            keys: formatChord("Alt+ArrowDown", platform),
                            withheld: index === ids.length - 1 ? t("databases.view.last") : null,
                            run: () => step(id, 1),
                          },
                          { label: t("common.remove"), separated: true, run: () => drop(index) },
                        ]}
                      />
                    </DropdownMenu>
                  </>
                }
              >
                {skipped ? (
                  <p className="min-w-0 py-1 text-muted-foreground max-md:px-1 touch:py-3">
                    {skipped.why}
                  </p>
                ) : (
                  <ConditionAsked
                    property={property!}
                    asked={asked}
                    inPage={inPage}
                    keep={(next) => set(colours.with(index, { ...next, colour }))}
                  />
                )}
              </OpenLine>
            );
          })}
        </ul>
      )}
      {askable.length === 0 ? (
        <p className="px-1 text-muted-foreground">{t("databases.lines.noProperty")}</p>
      ) : (
        <>
          <p className="px-1 text-xs text-muted-foreground">
            {colours.length > 1 ? t("databases.lines.firstRule") : t("databases.lines.aRule")}
          </p>
          <AddFrom
            label={t("databases.lines.addRule")}
            choices={askable.map(signed)}
            onAdd={(id) =>
              set([
                ...colours,
                {
                  ...newCondition(
                    askable.find((each) => each.id === id)!,
                    inPage,
                  ),
                  colour: afterThat(colours.at(-1)?.colour),
                },
              ])
            }
          />
        </>
      )}
    </>
  );
}
