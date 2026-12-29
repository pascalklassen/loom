// The one small panel for a Property, wherever its name shows: a new one gets a name
// and then a type, one that is there gets another name. Changes are kept at once.
// What a type has to set up goes on in the same panel (`Panel`'s `back`).

import { propertyTypes, type Property, type PropertyType, type View } from "@loom/contract";
import { nameTrouble, propertiesOf, typeNames } from "@loom/databases";
import { Input } from "@loom/ui/components/input";
import { Panel, type PanelProps } from "@loom/ui/components/panel";
import { useQueryClient } from "@tanstack/react-query";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { addProperty, renameProperty, type OpenDatabase } from "./database-query.ts";
import { TypeSign } from "./property-types.tsx";

/** Marks the button with a Property's name, where a panel for it opens. */
export const nameOf = (propertyId: string) => ({ "data-property-name": propertyId });

interface Opened {
  /** Null for a new one. */
  property: string | null;
  at: HTMLElement;
}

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
  const [made, setMade] = useState<string>();
  const properties = propertiesOf(database.setup);
  const property = properties.find(({ id }) => id === opened?.property);
  const isThere = properties.some(({ id }) => id === made);
  // What was just made may stand past the edge of a wide table.
  useLayoutEffect(() => {
    if (!made || !isThere) return;
    const name = document.querySelector<HTMLElement>(`[data-property-name="${made}"]`);
    name?.scrollIntoView({ block: "nearest", inline: "nearest" });
    name?.focus({ preventScroll: true });
    setMade(undefined);
  }, [made, isThere]);
  const shared = { databaseId, properties, close: () => setOpened(undefined) };
  return {
    open: (which, at) => setOpened({ property: which?.id ?? null, at }),
    isOpen: (which) => opened?.property === (which?.id ?? null) && opened !== undefined,
    panel: !opened ? null : opened.property === null ? (
      <NewProperty
        {...shared}
        at={opened.at}
        view={view}
        onMade={(added) => {
          setMade(added.id);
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
          side={side ?? "bottom"}
        />
      )
    ),
  };
}

interface InPanel {
  databaseId: string;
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
  const choices = () => [...types.current!.querySelectorAll<HTMLElement>("button")];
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
        {propertyTypes.map((type) => (
          <button
            key={type}
            type="button"
            disabled={trouble !== null || making}
            onClick={() => void make(type)}
            className="flex min-h-row items-center gap-2 rounded-lg px-2 text-left outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
          >
            <TypeSign type={type} />
            {typeNames[type]}
          </button>
        ))}
      </div>
    </Panel>
  );
}

function PropertySetup({
  databaseId,
  properties,
  at,
  close,
  property,
  side,
}: InPanel & { property: Property; side: NonNullable<PanelProps["side"]> }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(property.name);
  const trouble = nameTrouble(name, properties, property.id);
  /** What can't be a name leaves the one it has. */
  const keep = () => {
    const words = name.trim();
    if (trouble || !words) return setName(property.name);
    if (words !== property.name) void renameProperty(queryClient, databaseId, property, words);
  };
  return (
    <Panel open anchor={at} side={side} title="Property" onClose={close}>
      <NameField
        name={name}
        onName={setName}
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
    </Panel>
  );
}

function NameField({
  name,
  onName,
  trouble,
  onBlur,
  onKeyDown,
}: {
  name: string;
  onName: (name: string) => void;
  trouble: string | null;
  onBlur?: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const why = useId();
  return (
    <div className="flex flex-col gap-1">
      <Input
        autoFocus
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
