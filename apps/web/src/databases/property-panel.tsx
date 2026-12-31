// The one small panel for a Property, wherever its name shows: a new one gets a name
// and then a type, one that is there gets another name. Changes are kept at once.
// What a type has to set up is under its name, and a new one goes on with it.
// A Formula alone has a Save: its line counts once it works (formula-field.tsx). From a
// View it starts at the list of all of them, and each step leads back there.

import {
  propertyTypes,
  titleColumn,
  type DatabaseSetup,
  type Property,
  type PropertyFit,
  type PropertyType,
  type View,
} from "@loom/contract";
import {
  hasOptions,
  isMirror,
  nameTrouble,
  plansDays,
  propertiesOf,
  shownType,
  takesRules,
  titleNameOf,
  typeName,
  typeTrouble,
} from "@loom/databases";
import type { Formula } from "@loom/formula";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Panel, type PanelProps } from "@loom/ui/components/panel";
import { Switch } from "@loom/ui/components/switch";
import { touchSized } from "@loom/ui/lib/touch";
import { useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { inView } from "./at-view.ts";
import { useBroken, type Broken } from "./broken-formula.tsx";
import { ButtonSetup } from "./button-setup.tsx";
import { did, type OpenDatabase } from "./database-query.ts";
import { FillSetup } from "./fill-setup.tsx";
import { FormulaField, type Guard } from "./formula-field.tsx";
import { NameField, OtherName } from "./name-field.tsx";
import { OtherSideSetup, PagesSetup } from "./pages-setup.tsx";
import {
  addProperty,
  changeFormula,
  changeProperty,
  lostLine,
  removeProperty,
  renameTitle,
} from "./property-changes.ts";
import { PropertyList } from "./property-list.tsx";
import { IdSetup } from "./id-setup.tsx";
import { NumberSetup } from "./number-setup.tsx";
import { PropertyOptions } from "./property-options.tsx";
import { PropertyTypeSetup } from "./property-type-setup.tsx";
import { TypeSign } from "./property-types.tsx";
import { ReminderSetup } from "./reminder-setup.tsx";
import { RuleSetup } from "./rule-setup.tsx";
import { TodaySetup } from "./today-setup.tsx";
import type { ViewHandle } from "./view-changes.ts";

/** Marks the button with a Property's name, where a panel for it opens. */
export const nameOf = (propertyId: string) => ({ "data-property-name": propertyId });

/** What the panel shows: all Properties of the View, a new one, the rows' titles, or one that is there. */
type Step =
  | { is: "list"; /** The one the person comes back from. */ from?: string }
  | { is: "new"; /** It is a Formula, whose line is written first. */ formula?: boolean }
  | { is: "title" }
  | { is: "setup"; property: string; /** It was just made. */ isNew?: boolean };

interface Opened {
  step: Step;
  at: HTMLElement;
  /** It began at the list, and leads back there. */
  fromList?: boolean;
  /** The row it was opened at. */
  row?: string | undefined;
  /** What taking a broken Formula back would empty, which is asked there. */
  asks?: PropertyFit | undefined;
}

/** What a type does beside holding a value, where the person picks one. */
const aboutType = (type: PropertyType): string | null =>
  type === "status"
    ? t("databases.setup.makesTasks")
    : type === "id"
      ? t("databases.setup.countsRows")
      : null;

/** Whether there is more to set up than its name. */
const hasSetup = (type: PropertyType) =>
  hasOptions(type) || type === "pages" || type === "number" || type === "id" || type === "button";

export interface PropertyPanels {
  /**
   * At a row's value, `row` is that row: a Formula is tried on it. `asks` is what doesn't
   * fit when a broken one is taken back, which it asks first.
   */
  open: (property: Property | null, at: HTMLElement, of?: Pick<Opened, "row" | "asks">) => void;
  /** For the name of the rows' titles. */
  openTitle: (at: HTMLElement) => void;
  isTitleOpen: boolean;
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
  row,
  onMade,
}: {
  databaseId: string;
  database: OpenDatabase;
  /** Where a new one shows. */
  view: View | undefined;
  /** Changes that View: which Properties it shows, and in which order. */
  change?: ViewHandle["change"];
  side?: NonNullable<PanelProps["side"]>;
  /** The row a Formula is tried on, unless it is opened at another one's value. */
  row?: string | undefined;
  /** For a place where a new one doesn't show by itself. */
  onMade?: (property: Property) => void;
}): PropertyPanels {
  const [opened, setOpened] = useState<Opened>();
  /** What was just made, until it shows, and what its panel stood at. */
  const [made, setMade] = useState<{ id: string; type: PropertyType; at: HTMLElement }>();
  const properties = propertiesOf(database.setup);
  const broken = useBroken(databaseId, database);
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
  const from = step?.is === "title" ? titleColumn : property?.id;
  /** What is typed and not kept yet may keep the panel where it is. */
  const guard = useRef<Guard | null>(null);
  const unlessHeld = (go: () => void) => (by: "esc" | "leaving") => {
    if (guard.current?.(by) ?? true) go();
  };
  const go = (next: Step) => setOpened((now) => now && { ...now, step: next });
  const back = opened?.fromList
    ? {
        label: t("things.properties"),
        go: unlessHeld(() => go(from ? { is: "list", from } : { is: "list" })),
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
    | (Pick<PanelProps, "title" | "kind" | "back"> & { key: string; inside: ReactNode })
    | undefined => {
    switch (step?.is) {
      case "list":
        return {
          title: t("things.properties"),
          key: "list",
          inside: view && change && (
            <PropertyList
              properties={properties}
              titleName={titleNameOf(database.setup)}
              view={view}
              change={change}
              from={step.from}
              broken={broken}
              open={(id) =>
                go(
                  id === null
                    ? { is: "new" }
                    : id === titleColumn
                      ? { is: "title" }
                      : { is: "setup", property: id },
                )
              }
            />
          ),
        };
      case "title":
        return {
          title: t("databases.setup.property"),
          key: titleColumn,
          back,
          inside: <TitleSetup databaseId={databaseId} setup={database.setup} close={close} />,
        };
      case "new":
        return {
          title: t("databases.setup.new"),
          key: "new",
          ...(step.formula
            ? {
                kind: "formula",
                back: {
                  label: t("databases.setup.allTypes"),
                  // The line waits there, whether it works or not.
                  go: (by) => {
                    if (by === "leaving" || (guard.current?.(by) ?? true)) go({ is: "new" });
                  },
                },
              }
            : { back }),
          inside: (
            <NewProperty
              {...shared}
              view={view}
              change={change}
              onMade={madeOne}
              isFormula={step.formula ?? false}
              toFormula={() => go({ is: "new", formula: true })}
              drop={() => (opened?.fromList ? go({ is: "list" }) : close())}
              row={row}
              guard={guard}
            />
          ),
        };
      case "setup":
        return (
          property && {
            ...(property.type === "formula"
              ? { title: t("databases.types.formula"), kind: "formula" }
              : { title: t("databases.setup.property") }),
            key: property.id,
            back,
            inside: (
              <PropertySetup
                {...shared}
                property={property}
                isNew={step.isNew ?? false}
                row={opened?.row ?? row}
                broken={broken.get(property.id)}
                asks={opened?.asks}
                guard={guard}
                close={close}
                done={() => (opened?.fromList ? go({ is: "list", from: property.id }) : close())}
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
    open: (which, at, of) =>
      setOpened({
        ...of,
        step: which ? { is: "setup", property: which.id } : { is: "new" },
        at,
      }),
    openTitle: (at) => setOpened({ step: { is: "title" }, at }),
    isTitleOpen: step?.is === "title",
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
        kind={content.kind ?? "setup"}
        side={(step?.is === "setup" || step?.is === "title") && !opened.fromList ? side : "bottom"}
        back={content.back}
        onClose={unlessHeld(close)}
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
  /** The row a Formula is tried on. */
  row: string | undefined;
  guard: RefObject<Guard | null>;
}

function NewProperty({
  databaseId,
  database,
  properties,
  view,
  change,
  onMade,
  isFormula,
  toFormula,
  drop,
  row,
  guard,
}: InPanel & {
  view: View | undefined;
  change: ViewHandle["change"] | undefined;
  onMade: (property: Property) => void;
  /** Its line is written now. */
  isFormula: boolean;
  toFormula: () => void;
  /** Its line isn't wanted. */
  drop: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [making, setMaking] = useState(false);
  /** A Formula's line, which stays while the person looks at the types again. */
  const [line, setLine] = useState<string | null>(null);
  const types = useRef<HTMLDivElement>(null);
  const trouble = nameTrouble(name, database.setup);
  const make = async (type: PropertyType, formula?: Formula, by?: "save" | "leaving") => {
    if (trouble || making) return;
    setMaking(true);
    // A View kept elsewhere, in a Page's text, is no part of the Database's act.
    const isItsOwn = database.setup.views.some(({ id }) => id === view?.id);
    const made = await addProperty(queryClient, databaseId, {
      name,
      type,
      ...(formula && { formula: formula.stored, lost: lostLine(formula) }),
      view: isItsOwn ? view : undefined,
    });
    setMaking(false);
    if (!made) return;
    if (view && !isItsOwn) change?.({ column: { id: made.property.id, shown: true } });
    if (by === "leaving") {
      did(
        queryClient,
        `${t("databases.did.added", { property: made.property.name })}.`,
        made.changes,
      );
    } else onMade(made.property);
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
      {isFormula ? (
        <FormulaField
          databaseId={databaseId}
          database={database}
          rowId={row}
          typed={line}
          onTyped={setLine}
          withheld={trouble !== null || making}
          guard={guard}
          save={(formula, by) => void make("formula", formula, by)}
          drop={drop}
        />
      ) : (
        <div
          ref={types}
          role="group"
          aria-label={t("databases.setup.type")}
          className="-mx-1 flex flex-col"
          onKeyDown={byArrows}
        >
          {propertyTypes.map((type) => {
            const why = typeTrouble(type, properties);
            const about = why ?? aboutType(type);
            return (
              <button
                key={type}
                type="button"
                disabled={trouble !== null || why !== null || making}
                onClick={() => (type === "formula" ? toFormula() : void make(type))}
                className="flex min-h-row items-center gap-2 rounded-lg px-2 text-left outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none group/type"
              >
                <span className="flex items-center gap-2 group-disabled/type:opacity-50">
                  <TypeSign type={type} />
                  {typeName(type)}
                </span>
                {about && (
                  <span className="ml-auto truncate text-xs text-muted-foreground">{about}</span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

/** The rows' titles: one that is always there, of which only the name can be another. */
function TitleSetup({
  databaseId,
  setup,
  close,
}: {
  databaseId: string;
  setup: DatabaseSetup;
  close: () => void;
}) {
  const queryClient = useQueryClient();
  return (
    <>
      <OtherName
        name={titleNameOf(setup)}
        autoFocus={!touchSized()}
        troubleWith={(name) => nameTrouble(name, setup, titleColumn)}
        keep={(name) => void renameTitle(queryClient, databaseId, setup, name)}
        close={close}
      />
      <p className="text-xs text-muted-foreground">{t("databases.setup.aboutTitle")}</p>
    </>
  );
}

function PropertySetup({
  databaseId,
  database,
  properties,
  property,
  isNew,
  row,
  broken,
  asks,
  guard,
  close,
  done,
  goes,
}: InPanel & {
  property: Property;
  broken: Broken | undefined;
  asks: PropertyFit | undefined;
  isNew: boolean;
  close: () => void;
  /** A Formula is saved. */
  done: () => void;
  /** It is deleted, and what shows instead comes. */
  goes: () => void;
}) {
  const queryClient = useQueryClient();
  /** What was typed of a Formula's line. */
  const [line, setLine] = useState<string | null>(null);
  const isFormula = property.type === "formula";
  return (
    <>
      <OtherName
        name={property.name}
        // What was just made goes on to its setup, and under a thumb no keyboard covers that.
        autoFocus={!isNew && !isFormula && !touchSized()}
        troubleWith={(name) => nameTrouble(name, database.setup, property.id)}
        keep={(name) => void changeProperty(queryClient, databaseId, property, { name })}
        close={close}
      />
      {isFormula ? (
        <FormulaField
          databaseId={databaseId}
          database={database}
          property={property}
          rowId={row}
          typed={line}
          onTyped={setLine}
          broken={broken}
          asks={asks}
          guard={guard}
          save={(formula, by) => {
            void changeFormula(queryClient, databaseId, property, formula);
            // Left, the panel goes by itself.
            if (by === "save") done();
          }}
        />
      ) : isMirror(property) ? (
        <OtherSideSetup property={property} />
      ) : (
        <PropertyTypeSetup databaseId={databaseId} properties={properties} property={property} />
      )}
      {shownType(property) === "number" && (
        <NumberSetup databaseId={databaseId} property={property} />
      )}
      {property.type === "id" && <IdSetup databaseId={databaseId} property={property} />}
      {property.type === "date" && (
        <TodaySetup databaseId={databaseId} database={database} property={property} />
      )}
      {plansDays(property) && <ReminderSetup databaseId={databaseId} property={property} />}
      {hasOptions(property.type) && (
        <PropertyOptions databaseId={databaseId} property={property} isNew={isNew} />
      )}
      {takesRules(property) && (
        <RuleSetup databaseId={databaseId} database={database} property={property} />
      )}
      <FillSetup databaseId={databaseId} database={database} property={property} />
      {property.type === "pages" && !isMirror(property) && (
        <PagesSetup databaseId={databaseId} database={database} property={property} />
      )}
      {property.type === "button" && (
        <ButtonSetup databaseId={databaseId} database={database} property={property} />
      )}
      <Switch
        className="mx-1"
        checked={!property.hidden}
        onCheckedChange={(shows) =>
          void changeProperty(queryClient, databaseId, property, { hidden: !shows })
        }
      >
        {t("databases.setup.onPage")}
      </Switch>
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
        {t("shell.delete")}
      </Button>
    </>
  );
}
