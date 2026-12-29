// The one small panel for a Property, wherever its name shows: a new one gets a name
// and then a type, one that is there gets another name. Changes are kept at once.
// What a type has to set up is under its name, and a new one goes on with it.

import { propertyTypes, type Property, type PropertyType, type View } from "@loom/contract";
import { hasOptions, nameTrouble, propertiesOf, typeNames, typeTrouble } from "@loom/databases";
import { Input } from "@loom/ui/components/input";
import { Panel, type PanelProps } from "@loom/ui/components/panel";
import { touchSized } from "@loom/ui/lib/touch";
import { useQueryClient } from "@tanstack/react-query";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import type { OpenDatabase } from "./database-query.ts";
import { PagesSetup } from "./pages-setup.tsx";
import { addProperty, changeProperty } from "./property-changes.ts";
import { PropertyOptions } from "./property-options.tsx";
import { TypeSign } from "./property-types.tsx";

/** Marks the button with a Property's name, where a panel for it opens. */
export const nameOf = (propertyId: string) => ({ "data-property-name": propertyId });

interface Opened {
  /** Null for a new one. */
  property: string | null;
  at: HTMLElement;
  /** It was just made, and goes on to its setup. */
  isNew?: boolean;
}

/** Whether there is more to set up than its name. */
const hasSetup = (type: PropertyType) => hasOptions(type) || type === "pages";

export interface PropertyPanels {
  open: (property: Property | null, at: HTMLElement) => void;
  /** Whether it is open for this Property, or with null for a new one. */
  isOpen: (property: Property | null) => boolean;
  /** Draws the open one. */
  panel: ReactNode;
}

/** The panel of a place that shows Properties by name: a View, or a row's page. */
export function usePropertyPanel({
  databaseId,
  database,
  view,
  side,
  onMade,
}: {
  databaseId: string;
  database: OpenDatabase;
  /** Where a new one shows. */
  view: View | undefined;
  side?: NonNullable<PanelProps["side"]>;
  /** For a place where a new one doesn't show by itself. */
  onMade?: (property: Property) => void;
}): PropertyPanels {
  const [opened, setOpened] = useState<Opened>();
  /** What was just made, until it shows, and what its panel stood at. */
  const [made, setMade] = useState<{ id: string; type: PropertyType; at: HTMLElement }>();
  const properties = propertiesOf(database.setup);
  const property = properties.find(({ id }) => id === opened?.property);
  const isThere = properties.some(({ id }) => id === made?.id);
  // What was just made may stand past the edge of a wide table.
  useLayoutEffect(() => {
    if (!made || !isThere) return;
    const name = document.querySelector<HTMLElement>(`[data-property-name="${made.id}"]`);
    name?.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (hasSetup(made.type)) setOpened({ property: made.id, at: name ?? made.at, isNew: true });
    else name?.focus({ preventScroll: true });
    setMade(undefined);
  }, [made, isThere]);
  const shared = { databaseId, database, properties, close: () => setOpened(undefined) };
  return {
    open: (which, at) => setOpened({ property: which?.id ?? null, at }),
    isOpen: (which) => opened?.property === (which?.id ?? null) && opened !== undefined,
    panel: !opened ? null : opened.property === null ? (
      <NewProperty
        {...shared}
        at={opened.at}
        view={view}
        onMade={(added) => {
          setMade({ id: added.id, type: added.type, at: opened.at });
          onMade?.(added);
        }}
      />
    ) : (
      property && (
        <PropertySetup
          key={property.id}
          {...shared}
          at={opened.at}
          property={property}
          isNew={opened.isNew ?? false}
          side={side ?? "bottom"}
        />
      )
    ),
  };
}

interface InPanel {
  databaseId: string;
  database: OpenDatabase;
  properties: readonly Property[];
  at: HTMLElement;
  close: () => void;
}

function NewProperty({
  databaseId,
  properties,
  at,
  close,
  view,
  onMade,
}: InPanel & { view: View | undefined; onMade: (property: Property) => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [making, setMaking] = useState(false);
  const types = useRef<HTMLDivElement>(null);
  const trouble = nameTrouble(name, properties);
  const make = async (type: PropertyType) => {
    if (trouble || making) return;
    setMaking(true);
    const made = await addProperty(queryClient, databaseId, { name, type, view });
    setMaking(false);
    if (!made) return;
    close();
    onMade(made);
  };
  const choices = () => [...types.current!.querySelectorAll<HTMLElement>("button:not(:disabled)")];
  const byArrows = (event: KeyboardEvent) => {
    const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!by) return;
    event.preventDefault();
    const all = choices();
    const next = all.indexOf(document.activeElement as HTMLElement) + by;
    all[(next + all.length) % all.length]?.focus();
  };
  return (
    <Panel open anchor={at} title="New Property" onClose={close}>
      <NameField
        name={name}
        onName={setName}
        trouble={trouble}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== "ArrowDown") return;
          event.preventDefault();
          choices()[0]?.focus();
        }}
      />
      <div
        ref={types}
        role="group"
        aria-label="Type"
        className="-mx-1 flex flex-col"
        onKeyDown={byArrows}
      >
        {propertyTypes.map((type) => {
          const why = typeTrouble(type, properties);
          const about = why ?? (type === "status" ? "Makes every row a Task" : null);
          return (
            <button
              key={type}
              type="button"
              disabled={trouble !== null || why !== null || making}
              onClick={() => void make(type)}
              className="flex min-h-row items-center gap-2 rounded-lg px-2 text-left outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none group/type"
            >
              <span className="flex items-center gap-2 group-disabled/type:opacity-50">
                <TypeSign type={type} />
                {typeNames[type]}
              </span>
              {about && (
                <span className="ml-auto truncate text-xs text-muted-foreground">{about}</span>
              )}
            </button>
          );
        })}
      </div>
    </Panel>
  );
}

function PropertySetup({
  databaseId,
  database,
  properties,
  at,
  close,
  property,
  isNew,
  side,
}: InPanel & { property: Property; isNew: boolean; side: NonNullable<PanelProps["side"]> }) {
  const queryClient = useQueryClient();
  /** While it is changed. */
  const [typed, setTyped] = useState<string | null>(null);
  const trouble = typed === null ? null : nameTrouble(typed, properties, property.id);
  /** What can't be a name leaves the one it has. */
  const keep = () => {
    const words = typed?.trim();
    if (!trouble && words && words !== property.name)
      void changeProperty(queryClient, databaseId, property, { name: words });
    setTyped(null);
  };
  return (
    <Panel open anchor={at} side={side} title="Property" onClose={close}>
      <NameField
        name={typed ?? property.name}
        // What was just made goes on to its values, and a thumb may want those too.
        autoFocus={!isNew && !(hasSetup(property.type) && touchSized())}
        onName={setTyped}
        trouble={trouble}
        onBlur={keep}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing || trouble) return;
          event.preventDefault();
          keep();
          close();
        }}
      />
      <p className="flex min-h-row items-center gap-2 px-1">
        <span className="w-14 text-muted-foreground">Type</span>
        <TypeSign type={property.type} />
        {typeNames[property.type]}
      </p>
      {hasOptions(property.type) && (
        <PropertyOptions databaseId={databaseId} property={property} isNew={isNew} />
      )}
      {property.type === "pages" && (
        <PagesSetup databaseId={databaseId} database={database} property={property} />
      )}
    </Panel>
  );
}

function NameField({
  name,
  autoFocus = true,
  onName,
  trouble,
  onBlur,
  onKeyDown,
}: {
  name: string;
  autoFocus?: boolean;
  onName: (name: string) => void;
  trouble: string | null;
  onBlur?: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const why = useId();
  return (
    <div className="flex flex-col gap-1">
      <Input
        autoFocus={autoFocus}
        aria-label="Name"
        placeholder="Name"
        aria-invalid={trouble !== null || undefined}
        aria-describedby={trouble === null ? undefined : why}
        value={name}
        onChange={(event) => onName(event.target.value)}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      />
      {trouble !== null && (
        <p id={why} role="alert" className="text-xs text-destructive">
          {trouble}
        </p>
      )}
    </div>
  );
}
