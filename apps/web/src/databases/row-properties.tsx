// A row's Properties on its own page, under the title: all of its Database's, in
// their order. A name opens the Property's panel, a value is changed where it stands. Those
// the person hid stand folded away under the others.

import { databaseOf, isTemplate, type Page, type Property } from "@loom/contract";
import { isMirror, propertiesOf } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Fold } from "@loom/ui/components/fold";
import { Panel } from "@loom/ui/components/panel";
import { cn } from "@loom/ui/lib/class-names";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Plus, Settings2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { usePages } from "../pages/pages-query.ts";
import { BrokenSign, useBroken, withWhy } from "./broken-formula.tsx";
import {
  databaseQuery,
  databasesQuery,
  hasReckoned,
  useDatabase,
  useToday,
  type OpenDatabase,
} from "./database-query.ts";
import { changeProperty } from "./property-changes.ts";
import { PropertyLines } from "./property-lines.tsx";
import { nameOf, usePropertyPanel } from "./property-panel.tsx";
import { TypeSign } from "./property-types.tsx";
import { valuesTogether } from "./values/from-value-to-value.ts";
import { RowValue } from "./values/row-value.tsx";

/**
 * Whether a Page's Properties are known, or it has none: until then what is under
 * them would move down as they come.
 */
export function usePropertiesKnown(page: Page): boolean {
  const home = databaseOf(usePages() ?? [], page);
  const setup = useQuery({ ...databaseQuery(home?.id ?? ""), enabled: home !== undefined });
  const today = useToday();
  const { data: databases } = useQuery(databasesQuery);
  if (!home) return true;
  if (!setup.data || !today) return false;
  return databases !== undefined || !hasReckoned(setup.data);
}

/** Nothing for a Page that is no row. */
export function RowProperties({ page }: { page: Page }) {
  const home = databaseOf(usePages() ?? [], page);
  return home && <PropertiesOf row={page} databaseId={home.id} />;
}

function PropertiesOf({ row, databaseId }: { row: Page; databaseId: string }) {
  const database = useDatabase(databaseId);
  const today = useToday();
  if (!database || !today) return <div aria-busy />;
  return <Properties row={row} databaseId={databaseId} database={database} today={today} />;
}

function Properties({
  row,
  databaseId,
  database,
  today,
}: {
  row: Page;
  databaseId: string;
  database: OpenDatabase;
  today: string;
}) {
  const queryClient = useQueryClient();
  const { views } = database.setup;
  const panels = usePropertyPanel({
    databaseId,
    database,
    // A Database with one View has nowhere else to show it yet. With several, those
    // stay as they are (issue 43).
    view: views.length === 1 ? views[0] : undefined,
    row: row.id,
  });
  const values = database.valuesOf(row.id);
  const broken = useBroken(databaseId, database);
  /** There is no column here to say why one doesn't work. */
  const failureOf = (propertyId: string) => {
    const failure = database.failureOf(row.id, propertyId);
    const why = broken.get(propertyId)?.why;
    return failure && why !== undefined ? { ...failure, error: why, why: "" } : failure;
  };
  // Nothing links to a Template as to a row.
  const properties = propertiesOf(database.setup).filter(
    (property) => !(isTemplate(row) && isMirror(property)),
  );
  // One that is hidden from its own panel goes once that is shut, which stands at its name.
  const isAside = (property: Property) => property.hidden === true && !panels.isOpen(property);
  const aside = properties.filter(isAside);
  const [unfolded, setUnfolded] = useState(false);
  const [choosingAt, setChoosingAt] = useState<HTMLElement | null>(null);
  const fold = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // It took the focus with it.
    if (document.activeElement === document.body && !unfolded) fold.current?.focus();
    // Only as one of them goes.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [aside.length]);
  const listed = (label: string, some: readonly Property[]) => (
    <dl aria-label={label} className="w-full">
      {some.map((property) => (
        <div key={property.id} className="flex items-center gap-1 py-px">
          <dt className="w-32 shrink-0">
            <button
              type="button"
              {...nameOf(property.id)}
              {...withWhy(property, broken.get(property.id))}
              aria-expanded={panels.isOpen(property)}
              onClick={(event) => panels.open(property, event.currentTarget)}
              className="-ml-2 flex min-h-7.5 max-w-full items-center gap-1.5 rounded-md px-2 text-left text-row text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-accent touch:min-h-11"
            >
              <TypeSign type={property.type} />
              <span className="truncate">{property.name}</span>
              <BrokenSign broken={broken.get(property.id)} />
            </button>
          </dt>
          <dd className="min-w-0 flex-1 sm:max-w-96">
            <RowValue
              row={row}
              property={property}
              value={values[property.id]}
              failure={failureOf(property.id)}
              today={today}
              empty={t("databases.cell.empty")}
              setUp={(at) => panels.open(property, at)}
            />
          </dd>
        </div>
      ))}
    </dl>
  );
  return (
    <div {...valuesTogether} className="flex flex-col items-start">
      {listed(
        t("things.properties"),
        properties.filter((each) => !isAside(each)),
      )}
      {aside.length > 0 && (
        <Button
          ref={fold}
          variant="ghost"
          size="sm"
          className="-ml-2.5 touch:-ml-3.5"
          aria-expanded={unfolded}
          onClick={() => setUnfolded(!unfolded)}
        >
          <ChevronRight className={cn("transition-transform", unfolded && "rotate-90")} />
          {t("databases.setup.hidden", { count: aside.length })}
          <BrokenSign broken={aside.map(({ id }) => broken.get(id)).find(Boolean)} />
        </Button>
      )}
      <Fold open={aside.length > 0 && unfolded} className="w-full">
        {listed(t("databases.setup.hiddenOnes"), aside)}
      </Fold>
      <div className="-ml-2.5 flex items-center touch:-ml-3.5">
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={panels.isOpen(null)}
          onClick={(event) => panels.open(null, event.currentTarget)}
        >
          <Plus />
          {t("databases.setup.add")}
        </Button>
        {properties.length > 0 && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("databases.setup.choose")}
            title={t("databases.setup.choose")}
            aria-expanded={choosingAt !== null}
            onClick={(event) => setChoosingAt(event.currentTarget)}
          >
            <Settings2 />
          </Button>
        )}
      </div>
      <Panel
        open={choosingAt !== null}
        anchor={choosingAt}
        title={t("databases.setup.onPages")}
        kind="setup"
        onClose={() => setChoosingAt(null)}
      >
        <PropertyLines
          properties={properties}
          picked={properties.filter(({ hidden }) => !hidden).map(({ id }) => id)}
          words={{
            picked: t("databases.setup.shown"),
            others: t("databases.setup.notShown"),
            pick: (property) => t("databases.setup.show", { property }),
          }}
          pick={(id, shows) =>
            void changeProperty(
              queryClient,
              databaseId,
              properties.find((each) => each.id === id)!,
              { hidden: !shows },
            )
          }
          broken={broken}
        />
      </Panel>
      {panels.panel}
    </div>
  );
}
