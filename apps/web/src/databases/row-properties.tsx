// A row's Properties on its own page, under the title: all of its Database's, in
// their order. A name opens the Property's panel, a value is changed where it stands.

import { databaseOf, type Page } from "@loom/contract";
import { propertiesOf } from "@loom/databases";
import { Button } from "@loom/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { usePages } from "../pages/pages-query.ts";
import { BrokenSign, useBroken, withWhy } from "./broken-formula.tsx";
import {
  databaseQuery,
  databasesQuery,
  hasFormulas,
  useDatabase,
  useToday,
  type OpenDatabase,
} from "./database-query.ts";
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
  return databases !== undefined || !hasFormulas(setup.data);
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
  return (
    <div {...valuesTogether} className="flex flex-col items-start">
      <dl aria-label="Properties" className="w-full">
        {propertiesOf(database.setup).map((property) => (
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
                empty="Empty"
                setUp={(at) => panels.open(property, at)}
              />
            </dd>
          </div>
        ))}
      </dl>
      <Button
        variant="ghost"
        size="sm"
        className="-ml-2.5 touch:-ml-3.5"
        aria-expanded={panels.isOpen(null)}
        onClick={(event) => panels.open(null, event.currentTarget)}
      >
        <Plus />
        Add a Property
      </Button>
      {panels.panel}
    </div>
  );
}
