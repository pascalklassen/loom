// "Filter" and "Sort" over a View: a button that says how many count, and the panel
// it opens. Its "…" opens the same kind of panel for its totals, and one for its colours
// (colours-panel.tsx). Each change counts at once, and there is no Save. A line whose
// Property or value is gone says so and is skipped; a Property comes back from there.

import { Filled, slot } from "../filled.tsx";
import {
  maxTotalLabel,
  titleColumn,
  type TotalKind,
  type ViewCondition,
  type ViewSort,
} from "@loom/contract";
import {
  isAskable,
  isSortable,
  isStamp,
  newCondition,
  propertiesOf,
  skippedBecause,
  sortsOf,
  sortWays,
  titleAndProperties,
  totalKindName,
  totalsOfColumn,
  typeName,
} from "@loom/databases";
import { spoken, t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Panel } from "@loom/ui/components/panel";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowUpDown, ListFilter } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { ConditionAsked, lastWords } from "./condition-asked.tsx";
import type { OpenDatabase } from "./database-query.ts";
import { NameField } from "./name-field.tsx";
import { inTrash, Line, signed, Skipped } from "./panel-lines.tsx";
import { AddFrom, Picker } from "./picker.tsx";
import { addProperty } from "./property-changes.ts";
import { TypeSign } from "./property-types.tsx";
import type { ViewHandle } from "./view-changes.ts";

type Of = ViewHandle & Pick<OpenDatabase, "setup">;
/** In a Page's text a filter can also ask for links to that Page. */
type Asked = Of & { inPage: boolean };
type Sorted = Of & { databaseId: string };
interface InBar {
  /** There is no room for a sign beside a count, nor in German beside its longer words. */
  narrow: boolean;
}

export function FilterButton({ narrow, ...of }: Asked & InBar) {
  return (
    <PanelButton
      label={t("databases.lines.filter")}
      count={of.view.filters.length}
      icon={<ListFilter />}
      narrow={narrow}
    >
      <Filters {...of} />
    </PanelButton>
  );
}

export function SortButton({ narrow, ...of }: Sorted & InBar) {
  return (
    <PanelButton
      label={t("databases.lines.sort")}
      count={of.view.sorts.length}
      icon={<ArrowUpDown />}
      narrow={narrow}
    >
      <Sorts {...of} />
    </PanelButton>
  );
}

function PanelButton({
  label,
  count,
  icon,
  narrow,
  children,
}: InBar & {
  label: string;
  count: number;
  icon: ReactNode;
  children: ReactNode;
}) {
  const [at, setAt] = useState<HTMLElement | null>(null);
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={at !== null}
        onClick={(event) => setAt(event.currentTarget)}
      >
        {!(narrow && (count > 0 || spoken() === "de-DE")) && icon}
        {label}
        {count > 0 && <span className="text-strong tabular-nums">{count}</span>}
      </Button>
      <Panel open={at !== null} anchor={at} title={label} kind="lines" onClose={() => setAt(null)}>
        {children}
      </Panel>
    </>
  );
}

/** What a View's "…" opens at itself: the totals of its rows, in the same lines. */
export function TotalsPanel({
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
      title={t("databases.lines.totals")}
      kind="lines"
      onClose={close}
    >
      <TotalLines {...of} />
    </Panel>
  );
}

function TotalLines({ setup, view, change }: Of) {
  const { totals } = view;
  const properties = propertiesOf(setup);
  const set = (id: string, total: TotalKind | null) => change({ column: { id, total } });
  return (
    <>
      {totals.length > 0 && (
        <ul aria-label={t("databases.lines.totals")} className="flex flex-col gap-2">
          {totals.map(({ property: id, total, label }) => {
            const drop = () => set(id, null);
            const property = properties.find((each) => each.id === id);
            const kinds = totalsOfColumn(property);
            if (id !== titleColumn && (!property || !kinds.includes(total))) {
              const gone = setup.properties.find((each) => each.id === id);
              const skipped = {
                name: gone?.name ?? t("databases.setup.aProperty"),
                why: property ? t("databases.lines.cantTotal") : t("databases.skipped.deleted"),
              };
              return (
                <Skipped
                  key={id}
                  skipped={skipped}
                  drop={drop}
                  inTrash={inTrash(setup, { property: id })}
                />
              );
            }
            const name = property?.name ?? t("databases.rowsFigure");
            return (
              <Line
                key={id}
                name={name}
                drop={drop}
                dropLabel={t("databases.lines.removeTotal", { property: name })}
              >
                <Picker
                  label={t("databases.lines.totalOf", { property: name })}
                  now={total}
                  choices={kinds.map((kind) => ({ id: kind, name: totalKindName(kind) }))}
                  onPick={(kind) => set(id, kind)}
                />
                <LabelField
                  of={name}
                  label={label}
                  keep={(to) => change({ column: { id, label: to } })}
                />
              </Line>
            );
          })}
        </ul>
      )}
      <AddTotal setup={setup} view={view} change={change} />
    </>
  );
}

/** What the person calls a total. Empty, it has Loom's name. */
function LabelField({
  of,
  label = "",
  keep,
}: {
  of: string;
  label: string | undefined;
  keep: (label: string | null) => void;
}) {
  /** What the person typed; a field that was only open keeps nothing. */
  const [typed, setTyped] = useState<string | null>(null);
  const trouble =
    (typed ?? "").trim().length > maxTotalLabel
      ? t("databases.lines.labelTooLong", { most: String(maxTotalLabel) })
      : null;
  const keepTyped = () => {
    setTyped(null);
    const words = typed?.trim();
    if (words !== undefined && !trouble && words !== label) keep(words || null);
  };
  return (
    <NameField
      listed
      label={t("databases.lines.labelOf", { property: of })}
      placeholder={t("databases.lines.label")}
      name={typed ?? label}
      onName={setTyped}
      trouble={trouble}
      onBlur={keepTyped}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing || trouble) return;
        event.preventDefault();
        keepTyped();
      }}
    />
  );
}

/** One more, with the usual one of the column that is picked; gone when each has one. */
export function AddTotal({ setup, view, change }: Of) {
  const properties = propertiesOf(setup);
  const has = (column: string) => view.totals.some(({ property }) => property === column);
  const left = properties.filter(
    (property) => totalsOfColumn(property).length > 0 && !has(property.id),
  );
  if (left.length === 0 && has(titleColumn)) return null;
  return (
    <AddFrom
      label={t("databases.lines.addTotal")}
      choices={[
        ...(has(titleColumn) ? [] : [{ id: titleColumn, name: t("databases.rowsFigure") }]),
        ...left.map(signed),
      ]}
      onAdd={(id) => {
        const [usual] = totalsOfColumn(properties.find((each) => each.id === id));
        if (usual) change({ column: { id, total: usual } });
      }}
    />
  );
}

function Filters({ setup, view, change, inPage }: Asked) {
  const { filters, match } = view;
  const list = useRef<HTMLUListElement>(null);
  const properties = titleAndProperties(setup);
  const askable = properties.filter(isAskable);
  const set = (next: ViewCondition[]) => change({ filters: next });
  return (
    <>
      {filters.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 px-1">
          <Filled text={t("databases.lines.rowsWhere", { all: slot })}>
            <Picker
              label={t("databases.lines.howMany")}
              now={match}
              choices={[
                { id: "all", name: t("databases.lines.all") },
                { id: "any", name: t("databases.lines.any") },
              ]}
              onPick={(next) => change({ match: next })}
            />
          </Filled>
        </div>
      )}
      {filters.length > 0 && (
        <ul ref={list} aria-label={t("databases.lines.conditions")} className="flex flex-col gap-2">
          {filters.map((condition, index) => {
            const drop = () => set(filters.toSpliced(index, 1));
            const property = properties.find(({ id }) => id === condition.property);
            const skipped = skippedBecause(setup, condition);
            // Two on one Property are two lines all the same.
            const key = `${condition.property} ${index}`;
            if (skipped || !property) {
              const gone = inTrash(setup, condition);
              return <Skipped key={key} skipped={skipped!} drop={drop} inTrash={gone} />;
            }
            return (
              <Line
                key={key}
                name={property.name}
                drop={drop}
                dropLabel={t("databases.lines.removeCondition", { property: property.name })}
              >
                <ConditionAsked
                  property={property}
                  asked={condition}
                  inPage={inPage}
                  keep={(next) => set(filters.with(index, next))}
                />
              </Line>
            );
          })}
        </ul>
      )}
      <AddFrom
        label={t("databases.lines.addCondition")}
        choices={askable.map(signed)}
        thenTo={() => lastWords(list.current)}
        onAdd={(id) =>
          set([
            ...filters,
            newCondition(
              properties.find((each) => each.id === id)!,
              inPage,
            ),
          ])
        }
      />
    </>
  );
}

/** What any Database can be sorted by, though it has no such Property yet. */
const stamps = ["created", "edited"] as const;

function Sorts({ databaseId, setup, view, change }: Sorted) {
  const queryClient = useQueryClient();
  const { sorts } = view;
  const properties = titleAndProperties(setup);
  const left = properties.filter(
    (property) => isSortable(property) && !sorts.some((sort) => sort.property === property.id),
  );
  const missing = stamps.filter((type) => !properties.some((each) => each.type === type));
  const set = (next: ViewSort[]) => change({ sorts: next });
  const sortBy = async (id: string) => {
    const type = missing.find((each) => each === id);
    const property = type
      ? // It isn't shown in the View, which nobody asked for.
        (await addProperty(queryClient, databaseId, { name: "", type, view: undefined }))?.property
      : properties.find((each) => each.id === id);
    // The newest first is what one looks for by them.
    if (property) set([...sorts, { property: property.id, down: isStamp(property) }]);
  };
  return (
    <>
      {sorts.length > 0 && (
        <ul aria-label={t("databases.lines.sortedBy")} className="flex flex-col gap-2">
          {sorts.map((sort, index) => {
            const drop = () => set(sorts.toSpliced(index, 1));
            const property = properties.find(({ id }) => id === sort.property);
            const skipped = skippedBecause(setup, sort);
            if (skipped || !property) {
              const gone = inTrash(setup, sort);
              return <Skipped key={sort.property} skipped={skipped!} drop={drop} inTrash={gone} />;
            }
            const [asItIs, turned] = sortWays(property);
            return (
              <Line
                key={sort.property}
                name={property.name}
                drop={drop}
                dropLabel={t("databases.lines.stopSorting", { property: property.name })}
              >
                <Picker
                  label={t("databases.lines.howSorts", { property: property.name })}
                  now={sort.down ? "down" : "up"}
                  choices={[
                    { id: "up", name: asItIs },
                    { id: "down", name: turned },
                  ]}
                  onPick={(way) => set(sorts.with(index, { ...sort, down: way === "down" }))}
                />
              </Line>
            );
          })}
        </ul>
      )}
      <p className="px-1 text-xs text-muted-foreground">
        {sortsOf(setup, view).length > 0
          ? t("databases.lines.removeSorting")
          : t("databases.lines.byHand")}
      </p>
      {left.length + missing.length > 0 && (
        <AddFrom
          label={t("databases.lines.sortBy")}
          choices={[
            ...left.map(signed),
            ...missing.map((type) => ({
              id: type,
              name: typeName(type),
              sign: <TypeSign type={type} />,
            })),
          ]}
          onAdd={(id) => void sortBy(id)}
        />
      )}
    </>
  );
}
