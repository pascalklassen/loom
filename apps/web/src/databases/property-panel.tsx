// The one small panel for a Property, wherever its name shows: a new one gets a name
// and then a type, one that is there gets another name. Changes are kept at once.
// What a type has to set up is under its name, and a new one goes on with it. From a
// View it starts at the list of all of them, and each step leads back there.

import { propertyTypes, type Property, type PropertyType, type View } from "@loom/contract";
import { hasOptions, nameTrouble, propertiesOf, typeNames, typeTrouble } from "@loom/databases";
import { Button } from "@loom/ui/components/button";
import { Panel, type PanelProps } from "@loom/ui/components/panel";
import { touchSized } from "@loom/ui/lib/touch";
import { useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { inView } from "./at-view.ts";
import type { OpenDatabase } from "./database-query.ts";
import { NameField, OtherName } from "./name-field.tsx";
import { PagesSetup } from "./pages-setup.tsx";
import { addProperty, changeProperty, removeProperty } from "./property-changes.ts";
import { PropertyList } from "./property-list.tsx";
import { NumberSetup } from "./number-setup.tsx";
import { PropertyOptions } from "./property-options.tsx";
import { PropertyTypeSetup } from "./property-type-setup.tsx";
import { TypeSign } from "./property-types.tsx";
import type { ViewHandle } from "./view-changes.ts";

/** Marks the button with a Property's name, where a panel for it opens. */
export const nameOf = (propertyId: string) => ({ "data-property-name": propertyId });

/** What the panel shows: all Properties of the View, a new one, or one that is there. */
type Step =
  | { is: "list"; /** The one the person comes back from. */ from?: string }
  | { is: "new" }
  | { is: "setup"; property: string; /** It was just made. */ isNew?: boolean };

interface Opened {
  step: Step;
  at: HTMLElement;
  /** It began at the list, and leads back there. */
  fromList?: boolean;
}

/** Whether there is more to set up than its name. */
const hasSetup = (type: PropertyType) => hasOptions(type) || type === "pages" || type === "number";

export interface PropertyPanels {
  open: (property: Property | null, at: HTMLElement) => void;
  /** Opens the list of all of them, for a View. */
  openList: (at: HTMLElement) => void;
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
  change,
  side = "bottom",
  onMade,
}: {
  databaseId: string;
  database: OpenDatabase;
  /** Where a new one shows. */
  view: View | undefined;
  /** Changes that View: which Properties it shows, and in which order. */
  change?: ViewHandle["change"];
  side?: NonNullable<PanelProps["side"]>;
  /** For a place where a new one doesn't show by itself. */
  onMade?: (property: Property) => void;
}): PropertyPanels {
  const [opened, setOpened] = useState<Opened>();
  /** What was just made, until it shows, and what its panel stood at. */
  const [made, setMade] = useState<{ id: string; type: PropertyType; at: HTMLElement }>();
  const properties = propertiesOf(database.setup);
  // A View in a Page's text learns of it a moment after its Database.
  const isShown = !view || !change || view.shown.some((id) => id === made?.id);
  const isThere = isShown && properties.some(({ id }) => id === made?.id);
  // What was just made may stand past the edge of a wide table.
  useLayoutEffect(() => {
    if (!made || !isThere) return;
    const name = inView(`[data-property-name="${made.id}"]`);
    name?.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (hasSetup(made.type))
      setOpened({ step: { is: "setup", property: made.id, isNew: true }, at: name ?? made.at });
    else name?.focus({ preventScroll: true });
    setMade(undefined);
  }, [made, isThere]);

  const close = () => setOpened(undefined);
  const step = opened?.step;
  const property =
    step?.is === "setup" ? properties.find(({ id }) => id === step.property) : undefined;
  const go = (next: Step) => setOpened((now) => now && { ...now, step: next });
  const back = opened?.fromList
    ? {
        label: "Properties",
        go: () => go(property ? { is: "list", from: property.id } : { is: "list" }),
      }
    : undefined;
  const madeOne = (added: Property) => {
    if (opened?.fromList) {
      go(
        hasSetup(added.type)
          ? { is: "setup", property: added.id, isNew: true }
          : { is: "list", from: added.id },
      );
      return;
    }
    setMade({ id: added.id, type: added.type, at: opened!.at });
    close();
    onMade?.(added);
  };
  const shared = { databaseId, database, properties };
  const drawn = ():
    | { title: string; key: string; back?: PanelProps["back"]; inside: ReactNode }
    | undefined => {
    switch (step?.is) {
      case "list":
        return {
          title: "Properties",
          key: "list",
          inside: view && change && (
            <PropertyList
              properties={properties}
              view={view}
              change={change}
              from={step.from}
              open={(id) => go(id === null ? { is: "new" } : { is: "setup", property: id })}
            />
          ),
        };
      case "new":
        return {
          title: "New Property",
          key: "new",
          back,
          inside: <NewProperty {...shared} view={view} change={change} onMade={madeOne} />,
        };
      case "setup":
        return (
          property && {
            title: "Property",
            key: property.id,
            back,
            inside: (
              <PropertySetup
                {...shared}
                property={property}
                isNew={step.isNew ?? false}
                close={close}
                goes={() => (opened?.fromList ? go({ is: "list" }) : close())}
              />
            ),
          }
        );
      default:
        return undefined;
    }
  };
  const content = drawn();
  return {
    open: (which, at) =>
      setOpened({ step: which ? { is: "setup", property: which.id } : { is: "new" }, at }),
    openList: (at) => setOpened({ step: { is: "list" }, at, fromList: true }),
    isOpen: (which) =>
      which === null ? step?.is === "new" : step?.is === "setup" && step.property === which.id,
    panel: opened && content && (
      <Panel
        // One that began at the list stays the same panel from step to step.
        key={opened.fromList ? "list" : content.key}
        open
        anchor={opened.at}
        title={content.title}
        side={step?.is === "setup" && !opened.fromList ? side : "bottom"}
        back={content.back}
        onClose={close}
      >
        <div key={content.key} className="contents">
          {content.inside}
        </div>
      </Panel>
    ),
  };
}

interface InPanel {
  databaseId: string;
  database: OpenDatabase;
  properties: readonly Property[];
}

function NewProperty({
  databaseId,
  database,
  properties,
  view,
  change,
  onMade,
}: InPanel & {
  view: View | undefined;
  change: ViewHandle["change"] | undefined;
  onMade: (property: Property) => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [making, setMaking] = useState(false);
  const types = useRef<HTMLDivElement>(null);
  const trouble = nameTrouble(name, properties);
  const make = async (type: PropertyType) => {
    if (trouble || making) return;
    setMaking(true);
    // A View kept elsewhere, in a Page's text, is no part of the Database's act.
    const isItsOwn = database.setup.views.some(({ id }) => id === view?.id);
    const made = await addProperty(queryClient, databaseId, {
      name,
      type,
      view: isItsOwn ? view : undefined,
    });
    setMaking(false);
    if (!made) return;
    if (view && !isItsOwn) change?.({ shown: [...view.shown, made.id] });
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
    <>
      <NameField
        name={name}
        autoFocus={!touchSized()}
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
    </>
  );
}

function PropertySetup({
  databaseId,
  database,
  properties,
  property,
  isNew,
  close,
  goes,
}: InPanel & {
  property: Property;
  isNew: boolean;
  close: () => void;
  /** It is deleted, and what shows instead comes. */
  goes: () => void;
}) {
  const queryClient = useQueryClient();
  return (
    <>
      <OtherName
        name={property.name}
        // What was just made goes on to its setup, and under a thumb no keyboard covers that.
        autoFocus={!isNew && !touchSized()}
        troubleWith={(name) => nameTrouble(name, properties, property.id)}
        keep={(name) => void changeProperty(queryClient, databaseId, property, { name })}
        close={close}
      />
      <PropertyTypeSetup databaseId={databaseId} properties={properties} property={property} />
      {property.type === "number" && <NumberSetup databaseId={databaseId} property={property} />}
      {hasOptions(property.type) && (
        <PropertyOptions databaseId={databaseId} property={property} isNew={isNew} />
      )}
      {property.type === "pages" && (
        <PagesSetup databaseId={databaseId} database={database} property={property} />
      )}
      <Button
        variant="ghost"
        size="sm"
        className="-ml-1.5 self-start touch:-ml-2.5"
        onClick={() => {
          goes();
          void removeProperty(queryClient, databaseId, property);
        }}
      >
        <Trash2 />
        Delete
      </Button>
    </>
  );
}
