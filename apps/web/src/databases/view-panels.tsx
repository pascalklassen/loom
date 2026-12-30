// "Filter" and "Sort" over a View: a button that says how many count, and the panel
// it opens. Its "…" opens the same kind of panel for its totals. Each change counts at once, and there is no Save. A line whose Property or
// value is gone says so and is skipped; a Property comes back from there.

import {
  statusParts,
  titleColumn,
  type ConditionTest,
  type Property,
  type TotalKind,
  type ViewCondition,
  type ViewSort,
} from "@loom/contract";
import {
  asksForNumber,
  asksForValue,
  conditionValueInWords,
  isAskable,
  isSortable,
  newCondition,
  optionsOf,
  propertiesOf,
  shownType,
  skippedBecause,
  sortsOf,
  sortWays,
  testsFor,
  testsInPage,
  testWords,
  totalNames,
  totalsOfColumn,
} from "@loom/databases";
import { Button } from "@loom/ui/components/button";
import { Panel } from "@loom/ui/components/panel";
import { ArrowUpDown, ListFilter } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { OpenDatabase } from "./database-query.ts";
import { inTrash, Line, signed, Skipped } from "./panel-lines.tsx";
import { NumberAsked } from "./number-asked.tsx";
import { AddFrom, Picker } from "./picker.tsx";
import type { ViewHandle } from "./view-changes.ts";

type Of = ViewHandle & Pick<OpenDatabase, "setup">;
/** In a Page's text a filter can also ask for links to that Page. */
type Asked = Of & { inPage: boolean };
interface InBar {
  /** There is no room for a sign beside a count. */
  narrow: boolean;
}

export function FilterButton({ narrow, ...of }: Asked & InBar) {
  return (
    <PanelButton
      label="Filter"
      count={of.view.filters.length}
      icon={<ListFilter />}
      narrow={narrow}
    >
      <Filters {...of} />
    </PanelButton>
  );
}

export function SortButton({ narrow, ...of }: Of & InBar) {
  return (
    <PanelButton label="Sort" count={of.view.sorts.length} icon={<ArrowUpDown />} narrow={narrow}>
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
        {!(narrow && count > 0) && icon}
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
    <Panel open={at !== null} anchor={at} title="Totals" kind="lines" onClose={close}>
      <TotalLines {...of} />
    </Panel>
  );
}

/** What the count of the rows is called among the Properties. */
const theRows = "Rows";

function TotalLines({ setup, view, change }: Of) {
  const { totals } = view;
  const properties = propertiesOf(setup);
  const has = (column: string) => totals.some((total) => total.property === column);
  const set = (id: string, total: TotalKind | null) => change({ column: { id, total } });
  const left = properties.filter(
    (property) => totalsOfColumn(property).length > 0 && !has(property.id),
  );
  return (
    <>
      {totals.length > 0 && (
        <ul aria-label="Totals" className="flex flex-col gap-2">
          {totals.map(({ property: id, total }) => {
            const drop = () => set(id, null);
            const property = properties.find((each) => each.id === id);
            const kinds = totalsOfColumn(property);
            if (id !== titleColumn && (!property || !kinds.includes(total))) {
              const gone = setup.properties.find((each) => each.id === id);
              const skipped = {
                name: gone?.name ?? "A Property",
                why: property
                  ? "can't be totalled like this now, so this is skipped"
                  : "was deleted, so this is skipped",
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
            const name = property?.name ?? theRows;
            return (
              <Line key={id} name={name} drop={drop} dropLabel="Remove the total of">
                <Picker
                  label={`Total of ${name}`}
                  now={total}
                  choices={kinds.map((kind) => ({ id: kind, name: totalNames[kind] }))}
                  onPick={(kind) => set(id, kind)}
                />
              </Line>
            );
          })}
        </ul>
      )}
      {(left.length > 0 || !has(titleColumn)) && (
        <AddFrom
          label="Add a total"
          choices={[
            ...(has(titleColumn) ? [] : [{ id: titleColumn, name: theRows }]),
            ...left.map(signed),
          ]}
          onAdd={(id) => {
            const [usual] = totalsOfColumn(properties.find((each) => each.id === id));
            if (usual) set(id, usual);
          }}
        />
      )}
    </>
  );
}

function Filters({ setup, view, change, inPage }: Asked) {
  const { filters, match } = view;
  const properties = propertiesOf(setup);
  const askable = properties.filter(isAskable);
  const set = (next: ViewCondition[]) => change({ filters: next });
  return (
    <>
      {filters.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 px-1">
          Rows where
          <Picker
            label="How many must be true"
            now={match}
            choices={[
              { id: "all", name: "all" },
              { id: "any", name: "any" },
            ]}
            onPick={(next) => change({ match: next })}
          />
          of these are true
        </div>
      )}
      {filters.length > 0 && (
        <ul aria-label="Conditions" className="flex flex-col gap-2">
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
              <Line key={key} name={property.name} drop={drop} dropLabel="Remove the condition on">
                <Picker
                  label={`What ${property.name} must be`}
                  now={condition.test}
                  choices={testsOf(property, inPage).map((id) => ({ id, name: testWords[id] }))}
                  onPick={(test) => set(filters.with(index, retested(property, condition, test)))}
                />
                {asksForValue(condition.test) && (
                  <Picker
                    label={`Which ${property.name}`}
                    now={String(condition.value)}
                    choices={valuesOf(property)}
                    onPick={(value) => set(filters.with(index, { ...condition, value }))}
                  />
                )}
                {asksForNumber(condition.test) && (
                  <NumberAsked
                    property={property}
                    value={Number(condition.value)}
                    keep={(value) => set(filters.with(index, { ...condition, value }))}
                  />
                )}
              </Line>
            );
          })}
        </ul>
      )}
      {askable.length === 0 ? (
        <p className="px-1 text-muted-foreground">There is no Property to ask about yet.</p>
      ) : (
        <AddFrom
          label="Add a condition"
          choices={askable.map(signed)}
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
      )}
    </>
  );
}

/** Without values there is none that it could be. */
const testsOf = (property: Property, inPage: boolean): ConditionTest[] => {
  const type = shownType(property);
  return (inPage ? testsInPage(type) : testsFor[type]).filter(
    (test) => !asksForValue(test) || optionsOf(property).length > 0,
  );
};

/** The same condition with another question, and the value it had if that takes one. */
function retested(property: Property, was: ViewCondition, test: ConditionTest): ViewCondition {
  if (asksForNumber(test)) return { property: was.property, test, value: Number(was.value ?? 0) };
  const value = was.value ?? optionsOf(property)[0]?.id;
  return { property: was.property, test, ...(asksForValue(test) && value ? { value } : {}) };
}

/** What a condition can name: a whole part of a Status first, then each value. */
const valuesOf = (property: Property) =>
  [
    ...(property.type === "status" ? statusParts : []),
    ...optionsOf(property).map(({ id }) => id),
  ].map((id) => ({ id: id as string, name: conditionValueInWords(property, id)! }));

function Sorts({ setup, view, change }: Of) {
  const { sorts } = view;
  const properties = propertiesOf(setup);
  const left = properties.filter(
    (property) => isSortable(property) && !sorts.some((sort) => sort.property === property.id),
  );
  const set = (next: ViewSort[]) => change({ sorts: next });
  return (
    <>
      {sorts.length > 0 && (
        <ul aria-label="Sorted by" className="flex flex-col gap-2">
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
                dropLabel="Stop sorting by"
              >
                <Picker
                  label={`How ${property.name} sorts`}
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
          ? "Remove the sorting to put rows in order by hand."
          : "Rows are in the order you gave them."}
      </p>
      {left.length > 0 && (
        <AddFrom
          label="Sort by"
          choices={left.map(signed)}
          onAdd={(property) => set([...sorts, { property, down: false }])}
        />
      )}
    </>
  );
}
