// What the person does to a Database besides its rows' Pages: its Properties,
// its rows' values, and the way back from each. All of it is a change to a
// Page, so it goes through `Pages`, and with it into the history. Each open
// Database is followed here: its setup and values, one delta for each act.

import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  insideOf,
  maxPropertyName,
  plainTitleName,
  type databaseContract,
  type DatabaseDelta,
  type DatabaseListed,
  type DatabaseSetup,
  type DatabaseSnapshot,
  type Day,
  type LeftAlone,
  type Option,
  type Page,
  type Property,
  type PropertyType,
  type Repeat,
  type RowValues,
  type SetupEdit,
  type StatusPart,
  type StoredValue,
  type View,
  type Waits,
} from "@loom/contract";
import { t } from "@loom/language";
import {
  asLine,
  eachIn,
  emptyButton,
  freeName,
  freeViewName,
  hasOptions,
  insteadOf,
  kindTrouble,
  layoutName,
  layoutSet,
  listIn,
  nameTrouble,
  newProperty,
  newSetup,
  newView,
  optionNamed,
  optionOf,
  placed,
  positionAtEnd,
  pressOf,
  propertiesOf,
  quickProperties,
  repeatOf,
  repeatTrouble,
  shownAtFirst,
  tidyPrefix,
  tidyRepeat,
  typeName,
  viewPlaced,
  viewPositionAtEnd,
  withColumn,
  type NamedDatabase,
  type Press,
  type WorkedOut,
  tidyReminders,
  tidyTodayWhen,
  addDays,
  sprintDays,
  sprintProperty,
  sprintRepeat,
  statusOf,
} from "@loom/databases";
import type { z } from "zod";
import { dailyDatabase, refuseNotesDay } from "../daily-notes/daily-table.ts";
import type { Database } from "../db/database.ts";
import { LiveList } from "../live-list.ts";
import { LiveStream } from "../live-stream.ts";
import { PageError, refuseFor } from "../pages/page-error.ts";
import { forThePerson } from "../settings/for-the-person.ts";
import {
  comesOrGoes,
  type ChangedBy,
  type PageChanged,
  type Pages,
  type Gave,
  type TogetherPages,
} from "../pages/pages.ts";
import { asType, giveKind, type KindGiven, type KindToGive } from "./change-type.ts";
import { giveTypeBack, typeBefore } from "./type-before.ts";
import { heldInRows, workedOutIn } from "./work-out.ts";
import {
  everyDatabase,
  areRowsTogether,
  isTemplateOf,
  givesIn,
  homeIn,
  noSuchOption,
  noSuchProperty,
  noSuchView,
  oneStatus,
  pagesNaming,
  pagesWithValue,
  propertyOf,
  setupOf,
  staysAsItWas,
  valueOf,
  valuesOf,
  viewsDrawnBy,
  valuesOfRows,
  type Reader,
  type SetupChange,
} from "./database-table.ts";

type Asked<Call extends keyof typeof databaseContract> = z.infer<
  NonNullable<(typeof databaseContract)[Call]["~orpc"]["inputSchema"]>
>;

/** The single changes an act made. */
interface Did {
  changes: number[];
}
/** The same where rows were given values: which others moved along with them, if any did. */
interface DidAlong extends Did {
  along?: string[];
}
const didAlong = ({ changes, along }: Omit<Gave<unknown>, "did">): DidAlong => ({
  changes,
  ...(along.length > 0 ? { along } : {}),
});

/** A window that was away for longer takes the whole Database again. */
const deltasKept = 64;

export class Databases {
  readonly #db: Database;
  readonly #pages: Pages;
  readonly #today: () => Day;
  /** Every Database with its Properties, for the Formulas of the others. */
  readonly live: LiveList<DatabaseListed>;
  readonly #followed = new Map<string, LiveStream<DatabaseSnapshot, DatabaseDelta>>();

  constructor({ db, pages, today }: { db: Database; pages: Pages; today: () => Day }) {
    this.#db = db;
    this.#pages = pages;
    this.#today = today;
    this.live = new LiveList(() => this.#listed());
    pages.onChanged((changed) => {
      this.#tell(changed);
      this.#tellList(changed);
    });
    pages.onForgotten((databaseId) => {
      const setup = setupOf(db, databaseId);
      if (setup) this.#followed.get(databaseId)?.publish({ setup });
      this.#tellListOf([databaseId]);
    });
  }

  /** What a tool puts into the chat for the person, with numbers and days as they have them. */
  forThePerson<Given>(write: () => Given extends PromiseLike<unknown> ? never : Given): Given {
    return forThePerson(this.#db, write);
  }

  /** A Database's setup and what its rows hold, then all that changes. */
  follow(databaseId: string, resumeFrom: string | undefined, signal?: AbortSignal) {
    if (!setupOf(this.#db, databaseId)) {
      throw new PageError("not-found", () => t("refused.pages.noDatabase", { id: databaseId }));
    }
    let stream = this.#followed.get(databaseId);
    if (!stream) {
      stream = new LiveStream({
        snapshot: () => ({
          // One that is a plain Page again has nothing left to show.
          setup: setupOf(this.#db, databaseId) ?? { properties: [], views: [] },
          rows: valuesOfRows(this.#db, databaseId),
        }),
        capacity: deltasKept,
      });
      this.#followed.set(databaseId, stream);
    }
    return stream.follow(resumeFrom, signal);
  }

  #listed(): DatabaseListed[] {
    return everyDatabase(this.#db).map(({ id, name, properties, titleName }) => ({
      id,
      name,
      properties,
      titleName,
    }));
  }

  /** What a Database is called, or its Properties. Whether it is in the Trash says the list of Pages. */
  #tellList(changed: readonly PageChanged[]): void {
    const told = changed.flatMap(({ page, edit }) => {
      const isIn = edit.type === "setup" || (page.database && listedEdits.has(edit.type));
      return isIn && !(edit.type === "setup" && edit.of === "view") ? [page.id] : [];
    });
    this.#tellListOf(told);
  }

  #tellListOf(databaseIds: readonly string[]): void {
    if (databaseIds.length === 0) return;
    const all = new Map(this.#listed().map((each) => [each.id, each]));
    for (const id of new Set(databaseIds)) {
      const database = all.get(id);
      if (database) this.live.upserted(database);
      else this.live.removed(id);
    }
  }

  #tell(changed: readonly PageChanged[]): void {
    const deltas = new Map<string, { setup: boolean; rows: Set<string> }>();
    const deltaOf = (databaseId: string) => {
      const delta = deltas.get(databaseId) ?? { setup: false, rows: new Set<string>() };
      deltas.set(databaseId, delta);
      return delta;
    };
    for (const { page, edit } of changed) {
      if (edit.type === "setup") {
        const delta = deltaOf(page.id);
        delta.setup = true;
        // One that is back brings its values along.
        if (comesOrGoes(edit) && !isGone(edit)) {
          for (const row of pagesWithValue(this.#db, edit.id)) delta.rows.add(row);
        }
      } else if (page.parentId !== null && bringsValues.has(edit.type)) {
        deltaOf(page.parentId).rows.add(page.id);
      }
    }
    for (const [databaseId, { setup, rows }] of deltas) {
      const stream = this.#followed.get(databaseId);
      if (!stream) continue;
      const now = setup ? setupOf(this.#db, databaseId) : null;
      stream.publish({
        ...(now ? { setup: now } : {}),
        ...(rows.size > 0
          ? { rows: [...rows].map((page) => ({ page, values: valuesOf(this.#db, page) })) }
          : {}),
      });
    }
  }

  /** Makes a Page without text a Database with one table. What is inside it are its rows now. */
  make(pageId: string, by: ChangedBy): Did {
    return this.#pages.together(by, (pages) => {
      const to = newSetup([], randomUUID);
      pages.setUp(pageId, { type: "setup", of: "database", id: pageId, field: "there", to });
      return { changes: pages.changes() };
    });
  }

  /** Has every new row start from this Template, or with null from none. */
  setEveryTemplate({ databaseId, template }: Asked<"setEveryTemplate">, by: ChangedBy): Did {
    return this.#pages.together(by, (pages) => {
      this.startEveryRowFrom(pages, databaseId, template);
      return { changes: pages.changes() };
    });
  }

  /** Has Quick note ask for these Properties, or with null for the first ones. */
  setQuickEntry({ databaseId, properties }: Asked<"setQuickEntry">, by: ChangedBy): Did {
    return this.#pages.together(by, (pages) => {
      const can = new Set(quickProperties(pages.setup(databaseId)).map(({ id }) => id));
      if (properties?.some((id) => !can.has(id))) throw noSuchProperty();
      setQuickEntryOf(pages, databaseId, properties && [...new Set(properties)]);
      return { changes: pages.changes() };
    });
  }

  /** The same as one of several changes. */
  startEveryRowFrom(pages: TogetherPages, databaseId: string, template: string | null): void {
    if (template === (pages.setup(databaseId).everyTemplate ?? null)) return;
    if (template !== null && !isTemplateOf(this.#db, template, databaseId)) throw noSuchTemplate();
    const setting = { type: "setup", of: "database", id: databaseId } as const;
    pages.setUp(databaseId, { ...setting, field: "everyTemplate", to: template });
  }

  setRepeat({ databaseId, template, repeat }: Asked<"setRepeat">, by: ChangedBy): Did {
    return this.#pages.together(by, (pages) => {
      this.repeat(pages, databaseId, template, repeat);
      return { changes: pages.changes() };
    });
  }

  /** The same as one of several changes. */
  repeat(pages: TogetherPages, databaseId: string, template: string, repeat: Repeat | null): void {
    setRepeatOf(this.#db, pages, databaseId, template, repeat);
  }

  /**
   * Adds a Property after the others, and at the end of a View when one is named. The other
   * side of a link is asked for from elsewhere, so it shows in the first View.
   */
  addProperty(
    {
      databaseId,
      name = "",
      type,
      formula,
      sets,
      linksTo,
      single,
      mirrors,
      view,
    }: Asked<"addProperty">,
    by: ChangedBy,
  ): Did & { property: Property } {
    return this.#pages.together(by, (pages) => {
      const setup = pages.setup(databaseId);
      refuseFor(() => nameTrouble(name, setup));
      const behind = mirrors === undefined ? undefined : propertyOf(this.#db, mirrors);
      const plain = () => (behind ? this.#pages.find(behind.databaseId)?.title.trim() : "");
      const { id } = addTo(pages, databaseId, {
        name:
          name.trim() ||
          freeName(
            forThePerson(this.#db, () => plainNameFrom(plain()) || typeName(type)),
            setup,
          ),
        type,
        ...(mirrors === undefined ? {} : { mirrors, linksTo: behind?.databaseId }),
        ...(formula === undefined ? {} : { formula }),
        ...(sets === undefined ? {} : { sets }),
      });
      // As if it were limited later: what isn't for it is refused.
      if (mirrors === undefined) changeSettings(pages, databaseId, id, { linksTo, single });
      const property = propertyIn(pages, databaseId, id);
      const at = view ?? (mirrors === undefined ? undefined : setup.views[0]?.id);
      if (at !== undefined) showIn(pages, databaseId, at, property);
      return { changes: pages.changes(), property };
    });
  }

  changeProperty(
    { databaseId, propertyId: id, name = "", ...settings }: Asked<"changeProperty">,
    by: ChangedBy,
  ): Did {
    return this.#pages.together(by, (pages) => {
      const property = propertyIn(pages, databaseId, id);
      const to = name.trim();
      if (to !== "" && to !== property.name) {
        pages.setUp(databaseId, { type: "setup", of: "property", id, field: "name", to });
      }
      changeSettings(pages, databaseId, id, settings);
      return { changes: pages.changes() };
    });
  }

  /** Gives a Property another type, or says what it would lose when that is more than it may. */
  changeType(
    { databaseId, propertyId, type, emptying }: Asked<"changeType">,
    by: ChangedBy,
  ): Did & KindGiven {
    return this.#pages.together(by, (pages) => {
      const given = this.giveType(pages, { databaseId, propertyId, type, emptying });
      return { ...given, changes: pages.changes() };
    });
  }

  /** The same as one of several changes. */
  giveType(
    pages: TogetherPages,
    { type, ...asked }: Omit<KindToGive, "to" | "today"> & { type: PropertyType },
  ): KindGiven {
    const property = propertyIn(pages, asked.databaseId, asked.propertyId);
    if (property.type === type) return { asks: null, kept: null };
    // Before it asks about what wouldn't fit.
    refuseNotesDay(this.#db, property.id);
    if (kindTrouble(property, type, pages.setup(asked.databaseId).properties) !== null) {
      throw new PageError("conflict", staysAsItWas(property.type, type) ?? oneStatus);
    }
    return giveKind(this.#db, pages, { ...asked, to: asType(type), today: this.#today() });
  }

  /** What has to be again what it was for a Formula to work, where another type is why it doesn't. */
  typeBefore({ propertyId }: Asked<"typeBefore">) {
    return typeBefore(this.#db, propertyId);
  }

  /** Gives a Property back a type it had, or says what it would lose, as `changeType` does. */
  giveTypeBack(asked: Asked<"giveTypeBack">, by: ChangedBy): Did & KindGiven {
    return this.#pages.together(by, (pages) => {
      const given = giveTypeBack(this.#db, pages, { ...asked, today: this.#today() });
      return { ...given, changes: pages.changes() };
    });
  }

  /** Puts a Property into the Trash. Its rows hold what they did, for when it comes back. */
  removeProperty({ databaseId, propertyId }: Asked<"removeProperty">, by: ChangedBy): Did {
    return this.#pages.together(by, (pages) => {
      removePropertyOf(pages, databaseId, propertyId);
      return { changes: pages.changes() };
    });
  }

  /** Has this Date say when the Tasks are due, or with null none. */
  setDueDate({ databaseId, propertyId: to }: Asked<"setDueDate">, by: ChangedBy): Did {
    return this.#pages.together(by, (pages) => {
      setDueDateOf(pages, databaseId, to);
      return { changes: pages.changes() };
    });
  }

  /** Gives a Database of Tasks sprints (docs/adr/0025). */
  addSprints(
    { databaseId, weeks, from }: Asked<"addSprints">,
    by: ChangedBy,
  ): Did & { sprints: Page; view: string } {
    return this.#pages.together(by, (pages) => {
      const tasks = this.#pages.find(databaseId);
      const setup = pages.setup(databaseId);
      if (!tasks || !statusOf(setup)) {
        throw new PageError("invalid", () => t("refused.databases.sprintsTasks"));
      }
      const before = sprintProperty(setup);
      if (before) {
        throw new PageError("conflict", () =>
          t("refused.databases.sprintsAlready", { property: before.name }),
        );
      }
      const words = forThePerson(this.#db, () => ({
        many: t("databases.sprints.many"),
        one: t("databases.sprints.one"),
        days: t("databases.sprints.days"),
        titled: t("databases.sprints.titled", { days: `{${t("databases.sprints.days")}}` }),
        current: t("databases.sprints.current"),
      }));
      const setupThere = newSetup([{ name: words.days, type: "date" }], randomUUID);
      const days = setupThere.properties[0]!;
      const newestFirst = setupThere.views.map((view) => ({
        ...view,
        sorts: [{ property: days.id, down: true }],
      }));
      // A row of a Database has its Pages in it, and none beside it but other rows.
      const isRow = tasks.parentId !== null && setupOf(this.#db, tasks.parentId) !== null;
      const sprints = pages.create({
        projectId: tasks.projectId,
        workspaceId: tasks.workspaceId,
        parentId: isRow ? null : tasks.parentId,
        title: words.many,
        icon: "🏁",
        setup: { ...setupThere, views: newestFirst },
      });
      if (!isRow) pages.move(sprints.id, { beside: databaseId, edge: "after" });
      const inside = insideOf(sprints);
      const daysFrom = (begins: Day) => {
        const span = sprintDays(begins, weeks);
        return { [days.id]: `${span.from}/${span.to}` };
      };
      // Its Date says how long the ones are that it makes.
      const its = { ...inside, title: words.titled, values: daysFrom(from), template: true };
      const template = pages.create(its);
      // The next one is made here too, so that taking this back takes all of it back.
      for (const begins of [from, addDays(from, weeks * 7)]) {
        pages.create({ ...inside, from: template.id, values: daysFrom(begins) });
      }
      const repeat = sprintRepeat(from, weeks, days.id);
      setRepeatOf(this.#db, pages, sprints.id, template.id, repeat);
      const property = addTo(pages, databaseId, {
        name: freeName(words.one, setup),
        type: "pages",
        linksTo: sprints.id,
        single: true,
        sprints: days.id,
      });
      for (const { id } of setup.views.slice(0, 1)) showIn(pages, databaseId, id, property);
      const view = addViewTo(pages, databaseId, {
        name: freeViewName(words.current, setup),
        ...layoutSet(setup, "board"),
        filters: [{ property: property.id, test: "current-sprint" }],
      });
      return { changes: pages.changes(), sprints, view: view.id };
    });
  }

  /** Has rows wait for others of the Database, or with null no more. */
  setWaits({ databaseId, waits }: Asked<"setWaits">, by: ChangedBy): Did {
    return this.#pages.together(by, (pages) => {
      setWaitsOf(pages, databaseId, waits);
      return { changes: pages.changes() };
    });
  }

  /** Has the column of the rows' titles go by another name. An empty one leaves what it has. */
  renameTitle({ databaseId, name }: Asked<"renameTitle">, by: ChangedBy): Did {
    return this.#pages.together(by, (pages) => {
      if (name.trim() !== "") renameTitleOf(pages, databaseId, name.trim());
      return { changes: pages.changes() };
    });
  }

  /** Adds a value to those a Property can have, or finds the one of that name, and gives it to a row. */
  addOption(
    { databaseId, propertyId, name, part, row }: Asked<"addOption">,
    by: ChangedBy,
  ): DidAlong & { option: Option } {
    const { did, ...done } = this.#pages.give(by, (pages) => {
      const option = addOptionTo(pages, databaseId, propertyId, { name, part });
      if (row !== undefined) {
        const { type } = propertyIn(pages, databaseId, propertyId);
        const held = listIn(valueOf(this.#db, row, propertyId));
        const value = type === "tags" ? [...held, option.id] : option.id;
        pages.giveValues(row, { [propertyId]: value });
      }
      return option;
    });
    return { ...didAlong(done), option: did };
  }

  changeOption(
    { databaseId, propertyId, optionId, ...asked }: Asked<"changeOption">,
    by: ChangedBy,
  ): Did {
    return this.#pages.together(by, (pages) => {
      changeOptionOf(pages, databaseId, propertyId, optionId, asked);
      return { changes: pages.changes() };
    });
  }

  /** Deletes a value, and says how many rows had it and what they have instead. */
  removeOption(
    { databaseId, propertyId, optionId }: Asked<"removeOption">,
    by: ChangedBy,
  ): Did & { rows: number; to: string | null } {
    return this.#pages.together(by, (pages) => {
      const to = insteadOf(propertyIn(pages, databaseId, propertyId), optionId);
      removeOptionOf(pages, databaseId, propertyId, optionId);
      return { changes: pages.changes(), rows: pages.rowsChanged(), to };
    });
  }

  /** Adds a View after the others, of everything there is. */
  addView(
    { databaseId, name, layout = "table" }: Asked<"addView">,
    by: ChangedBy,
  ): Did & { view: View } {
    return this.#pages.together(by, (pages) => {
      const setup = this.gives(databaseId, pages.setup(databaseId));
      const view = addViewTo(pages, databaseId, {
        name: asLine(name ?? "") || freeViewName(layoutName(layout), setup),
        ...layoutSet(setup, layout),
      });
      return { changes: pages.changes(), view };
    });
  }

  changeView({ databaseId, viewId, ...asked }: Asked<"changeView">, by: ChangedBy): Did {
    return this.#pages.together(by, (pages) => {
      changeViewOf(pages, databaseId, viewId, asked);
      return { changes: pages.changes() };
    });
  }

  removeView({ databaseId, viewId }: Asked<"removeView">, by: ChangedBy): Did {
    return this.#pages.together(by, (pages) => {
      removeViewOf(pages, databaseId, viewId);
      return { changes: pages.changes() };
    });
  }

  /** Has rows hold these values, all or none; null empties one. Some also go beside another row. */
  setValues(rows: Asked<"setValues">["rows"], by: ChangedBy): DidAlong {
    const done = this.#pages.give(by, (pages) => {
      for (const { page, values, to } of rows) {
        if (to) {
          if (!areRowsTogether(this.#db, page, to.beside)) {
            throw new PageError("invalid", () => t("refused.databases.otherDatabase"));
          }
          pages.move(page, to);
        }
        pages.giveValues(page, values);
      }
    });
    return didAlong(done);
  }

  /** Has rows get titles and values, and makes the rows and the values of a Choice they need. */
  giveCells(
    { databaseId, options, rows, added, under }: Asked<"giveCells">,
    by: ChangedBy,
  ): DidAlong {
    const done = this.#pages.give(by, (pages) => {
      const database = this.#pages.find(databaseId);
      if (!database) throw new PageError("not-found", () => t("refused.pages.gone"));
      /** What a new one is called, by its Property. */
      const made = new Map<string, Map<string, string>>();
      for (const { propertyId, name } of options) {
        const { id } = addOptionTo(pages, databaseId, propertyId, { name });
        made.set(propertyId, (made.get(propertyId) ?? new Map()).set(name, id));
      }
      const byId = (values: Record<string, StoredValue | null>) =>
        Object.fromEntries(
          Object.entries(values).map(([property, value]) => {
            const idOf = (name: string) => made.get(property)?.get(name) ?? name;
            if (Array.isArray(value)) return [property, value.map(idOf)];
            return [property, typeof value === "string" ? idOf(value) : value];
          }),
        );
      for (const { page, title, values } of rows) {
        if (this.#pages.find(page)?.parentId !== databaseId) {
          throw new PageError("not-found", () => t("refused.databases.noRow"));
        }
        if (title !== undefined) pages.retitle(page, asLine(title));
        pages.giveValues(page, byId(values));
      }
      // Each goes right under that row, or on top, so the first comes last.
      for (const { title, values } of added.toReversed()) {
        const row = { ...insideOf(database), title: asLine(title), values: byId(values) };
        const { id } = pages.create(row);
        if (under !== undefined) pages.move(id, { beside: under, edge: "after" });
      }
    });
    return didAlong(done);
  }

  /** Has a row hold all that one of its Buttons sets, and says what is another value now. */
  press(
    { page, propertyId }: Asked<"press">,
    by: ChangedBy,
  ): DidAlong & { values: Record<string, StoredValue | null> } {
    const { did, ...done } = this.#pages.give(by, (pages) => {
      const homeOf = homeIn(this.#db);
      const databaseId = homeOf(page);
      if (!databaseId) throw new PageError("not-found", () => t("refused.databases.noRow"));
      const button = propertyIn(pages, databaseId, propertyId);
      if (button.type !== "button")
        throw new PageError("invalid", () => t("refused.databases.pressType"));
      const press = this.#pressNow(pages.setup(databaseId), button, page);
      if (press.is === "empty") throw new PageError("conflict", () => emptyButton(button));
      const values = press.is === "ready" ? press.values : {};
      pages.giveValues(page, values);
      return values;
    });
    return { ...didAlong(done), values: did };
  }

  /** What one press would do to a row as it is now. Nothing is pressed. */
  wouldPress({ page, propertyId }: Asked<"press">): Press {
    const databaseId = homeIn(this.#db)(page);
    const setup = databaseId ? this.setup(databaseId) : null;
    const button = setup && propertiesOf(setup).find(({ id }) => id === propertyId);
    return button ? this.#pressNow(setup, button, page) : { is: "empty" };
  }

  #pressNow(setup: DatabaseSetup, button: Property, page: string): Press {
    return pressOf(setup, button, {
      values: valuesOf(this.#db, page),
      today: this.#today(),
      homeOf: homeIn(this.#db),
    });
  }

  /**
   * Takes back what single changes did, but for what was changed again since: that is named.
   * `gone` are the Pages that went into the Trash for it.
   */
  takeBack(
    changes: readonly number[],
    by: ChangedBy,
    gone: readonly string[] = [],
  ): Did & { left: { page: string; left: LeftAlone[] }[] } {
    return this.#pages.together(by, (pages) => {
      const left = pages.takeBack({ changes: new Set(changes), gone });
      return {
        changes: pages.changes(),
        left: [...left].flatMap(([page, each]) => (each.length > 0 ? [{ page, left: each }] : [])),
      };
    });
  }

  setup(databaseId: string) {
    return setupOf(this.#db, databaseId);
  }

  /**
   * Every Database there is, for whoever sees these Pages to write a Formula with: of the
   * others no name can be told or guessed. Those of `own` are known in any case.
   */
  everyOne(sees: (pageId: string) => boolean, own?: string): NamedDatabase[] {
    return everyDatabase(this.#db).map((each) =>
      each.id === own || sees(each.id) ? each : { ...each, unseen },
    );
  }

  /** A setup with what each of its Formulas gives, as a View goes by it. */
  gives(databaseId: string, setup: DatabaseSetup): DatabaseSetup {
    return givesIn(this.#db, databaseId, setup);
  }

  /**
   * A Database with its Formulas worked out, as whoever sees these Pages may know them.
   * `held` is what its rows hold, when that is at hand (`valuesOfRows`).
   */
  workedOut(
    databaseId: string,
    { sees, held }: { sees: (pageId: string) => boolean; held?: ReadonlyMap<string, RowValues> },
  ): WorkedOut<DatabaseSetup> | null {
    return workedOutIn(this.#db, {
      databaseId,
      all: this.everyOne(sees, databaseId),
      pages: () => this.#pages.list(),
      today: this.#today(),
      sees,
      held,
    });
  }

  /** The Views that a Custom block draws, but for those in a Page's text. */
  viewsDrawnBy(blockId: string): { databaseId: string; viewId: string }[] {
    return viewsDrawnBy(this.#db, blockId);
  }

  /** The Pages whose text may have a View that names one of these Properties or values. */
  textsNaming(ids: readonly string[]): readonly string[] {
    return ids.length === 0 ? [] : pagesNaming(this.#db, ids);
  }

  /** What one row holds, by Property. */
  values(pageId: string): RowValues {
    return valuesOf(this.#db, pageId);
  }

  /** The same for every row of a Database that holds anything. */
  valuesOfRows(databaseId: string): Map<string, RowValues> {
    return heldInRows(this.#db, databaseId);
  }
}

/** What whoever writes a Formula reads that names something of a Database they don't see. */
const unseen = "This chat doesn't see that Database.";

/** The changes besides its setup that a list of Databases tells. */
const listedEdits: ReadonlySet<string> = new Set(["made", "title"]);

/** Whether a Property isn't shown any more after this, or not yet. */
const isGone = (edit: SetupEdit & { of: "property" }): boolean =>
  edit.field === "deleted" ? edit.to : edit.field === "there" && edit.to?.deleted !== false;

/** A title as a Property can be called, which has no brackets or quotes; "" for nothing left of it. */
export const plainNameFrom = (title = ""): string =>
  title
    .replaceAll(/[[\]"]/g, "")
    .slice(0, maxPropertyName - 4)
    .trim();

const noSuchTemplate = () => new PageError("not-found", () => t("refused.databases.noTemplate"));

/** The changes after which a row holds something else than before, as its Database shows it. */
const bringsValues: ReadonlySet<string> = new Set(["made", "moved", "value"]);

// -- one change each, which the person's calls and Claude's tool make alike

function propertyIn(pages: TogetherPages, databaseId: string, propertyId: string): Property {
  const property = pages.setup(databaseId).properties.find(({ id }) => id === propertyId);
  if (!property || property.deleted) throw noSuchProperty();
  return property;
}

/** Changes what is given of what a Property has beside its name and type, where that is something else than it has. */
export function changeSettings(
  pages: TogetherPages,
  databaseId: string,
  id: string,
  {
    linksTo,
    single,
    sprints,
    look,
    decimals,
    bar,
    prefix,
    formula,
    sets,
    remind,
    todayWhen,
    rules,
    fill,
    hidden,
  }: Pick<
    Asked<"changeProperty">,
    | "linksTo"
    | "single"
    | "sprints"
    | "look"
    | "decimals"
    | "bar"
    | "prefix"
    | "formula"
    | "sets"
    | "remind"
    | "todayWhen"
    | "rules"
    | "fill"
    | "hidden"
  >,
): void {
  const was = propertyIn(pages, databaseId, id);
  const setting = { type: "setup", of: "property", id } as const;
  if (linksTo !== undefined && linksTo !== (was.linksTo ?? null)) {
    // Its sprints were rows of the other one.
    if (was.sprints) pages.setUp(databaseId, { ...setting, field: "sprints", to: null });
    pages.setUp(databaseId, { ...setting, field: "linksTo", to: linksTo });
  }
  if (single !== undefined && single !== (was.single ?? false)) {
    pages.setUp(databaseId, { ...setting, field: "single", to: single });
  }
  const { sprints: marked = null } = propertyIn(pages, databaseId, id);
  if (sprints !== undefined && sprints !== marked) {
    pages.setUp(databaseId, { ...setting, field: "sprints", to: sprints });
  }
  if (look !== undefined && look !== (was.look ?? null)) {
    pages.setUp(databaseId, { ...setting, field: "look", to: look });
  }
  if (decimals !== undefined && decimals !== (was.decimals ?? null)) {
    pages.setUp(databaseId, { ...setting, field: "decimals", to: decimals });
  }
  if (bar !== undefined && bar !== (was.bar ?? null)) {
    pages.setUp(databaseId, { ...setting, field: "bar", to: bar });
  }
  const before = prefix && tidyPrefix(prefix);
  if (before !== undefined && before !== (was.prefix ?? null)) {
    pages.setUp(databaseId, { ...setting, field: "prefix", to: before });
  }
  if (formula !== undefined && formula !== was.formula) {
    if (was.type !== "formula")
      throw new PageError("invalid", () => t("refused.databases.lineType"));
    pages.setUp(databaseId, { ...setting, field: "formula", to: formula });
  }
  if (sets !== undefined && !isDeepStrictEqual(sets, was.sets ?? [])) {
    if (was.type !== "button")
      throw new PageError("invalid", () => t("refused.databases.setsType"));
    pages.setUp(databaseId, { ...setting, field: "sets", to: sets });
  }
  const reminders = remind && tidyReminders(remind);
  if (reminders && !isDeepStrictEqual(reminders, was.remind ?? [])) {
    pages.setUp(databaseId, { ...setting, field: "remind", to: reminders });
  }
  const when = todayWhen && tidyTodayWhen(todayWhen);
  if (when !== undefined && !isDeepStrictEqual(when, was.todayWhen ?? null)) {
    pages.setUp(databaseId, { ...setting, field: "todayWhen", to: when });
  }
  if (rules !== undefined && !isDeepStrictEqual(rules, was.rules ?? [])) {
    pages.setUp(databaseId, { ...setting, field: "rules", to: rules });
  }
  if (fill !== undefined && !isDeepStrictEqual(fill, was.fill ?? null)) {
    pages.setUp(databaseId, { ...setting, field: "fill", to: fill });
  }
  if (hidden !== undefined && hidden !== (was.hidden ?? false)) {
    pages.setUp(databaseId, { ...setting, field: "hidden", to: hidden });
  }
}

/** Puts a Property into the Trash. */
export function removePropertyOf(pages: TogetherPages, databaseId: string, propertyId: string) {
  const { id } = propertyIn(pages, databaseId, propertyId);
  pages.setUp(databaseId, { type: "setup", of: "property", id, field: "deleted", to: true });
}

/** Puts a new Property after the others. */
export function addTo(
  pages: TogetherPages,
  databaseId: string,
  asked: Parameters<typeof newProperty>[0],
): Property {
  const { properties } = pages.setup(databaseId);
  const position = Math.max(-1, ...properties.map((each) => each.position)) + 1;
  const property = newProperty(asked, position, randomUUID);
  const { id } = property;
  pages.setUp(databaseId, { type: "setup", of: "property", id, field: "there", to: property });
  return property;
}

/** Shows a Property at the end of a View. */
export function showIn(
  pages: TogetherPages,
  databaseId: string,
  view: string,
  { id }: Property,
): void {
  const shown = pages.setup(databaseId).views.find((each) => each.id === view)?.shown ?? [];
  const to = [...shown, id];
  pages.setUp(databaseId, { type: "setup", of: "view", id: view, field: "shown", to });
}

/** Marks one of its Dates as the due date, or with null none, where that isn't so already. */
export function setDueDateOf(pages: TogetherPages, databaseId: string, to: string | null): void {
  if ((pages.setup(databaseId).dueDate ?? null) === to) return;
  pages.setUp(databaseId, { type: "setup", of: "database", id: databaseId, field: "dueDate", to });
}

/** Has Quick note ask for these, in this order, or with null for the first ones. */
export function setQuickEntryOf(
  pages: TogetherPages,
  databaseId: string,
  to: string[] | null,
): void {
  if (isDeepStrictEqual(pages.setup(databaseId).quickEntry ?? null, to)) return;
  const setting = { type: "setup", of: "database", id: databaseId } as const;
  pages.setUp(databaseId, { ...setting, field: "quickEntry", to });
}

/** Has rows wait for others by this, or with null no more, where that isn't so already. */
export function setWaitsOf(pages: TogetherPages, databaseId: string, to: Waits | null): void {
  if (isDeepStrictEqual(pages.setup(databaseId).waits ?? null, to)) return;
  pages.setUp(databaseId, { type: "setup", of: "database", id: databaseId, field: "waits", to });
}

/** Has the column of the rows' titles go by this name, where it doesn't already. */
export function renameTitleOf(pages: TogetherPages, databaseId: string, name: string): void {
  const to = name === plainTitleName ? null : name;
  if ((pages.setup(databaseId).titleName ?? null) === to) return;
  const setting = { type: "setup", of: "database", id: databaseId } as const;
  pages.setUp(databaseId, { ...setting, field: "titleName", to });
}

/** Has a Template of the Database's make rows by itself, or with null no more. */
export function setRepeatOf(
  db: Reader,
  pages: TogetherPages,
  databaseId: string,
  template: string,
  asked: Repeat | null,
): void {
  const setup = pages.setup(databaseId);
  const to = asked && tidyRepeat(asked);
  if (isDeepStrictEqual(repeatOf(setup, template), to)) return;
  if (to !== null) {
    if (!isTemplateOf(db, template, databaseId)) throw noSuchTemplate();
    if (dailyDatabase(db)?.databaseId === databaseId) {
      throw new PageError("conflict", () => t("refused.databases.dailyNotes"));
    }
    const there = eachIn(setup, to);
    const its = there === undefined ? null : setupOf(db, there);
    const gives = its ? givesIn(db, there!, its) : undefined;
    refuseFor(() => repeatTrouble(setup, to, gives));
  }
  pages.setUp(databaseId, { type: "setup", of: "template", id: template, field: "repeat", to });
}

/** The value of this name, which is added after the others when there is none. */
export function addOptionTo(
  pages: TogetherPages,
  databaseId: string,
  propertyId: string,
  {
    name: given,
    part,
    colour,
  }: Pick<Option, "name" | "colour"> & { part?: StatusPart | undefined },
): Option {
  const property = propertyIn(pages, databaseId, propertyId);
  const name = asLine(given);
  if (!hasOptions(property.type)) throw noSuchProperty();
  if (name === "") throw new PageError("invalid", () => t("refused.databases.valueName"));
  const there = optionNamed(property, name);
  if (there) return there;
  const id = randomUUID();
  const option: Option = {
    id,
    position: positionAtEnd(property),
    name,
    ...(part === undefined ? {} : { part }),
    ...(colour === undefined ? {} : { colour }),
    deleted: false,
  };
  pages.setUp(databaseId, {
    type: "setup",
    of: "option",
    in: propertyId,
    id,
    field: "there",
    to: option,
  });
  return option;
}

/** Changes what is given of a value. */
export function changeOptionOf(
  pages: TogetherPages,
  databaseId: string,
  propertyId: string,
  id: string,
  {
    name = "",
    part,
    colour,
    before,
  }: Pick<Asked<"changeOption">, "name" | "part" | "colour" | "before">,
): void {
  const setting = { type: "setup", of: "option", in: propertyId, id } as const;
  const property = propertyIn(pages, databaseId, propertyId);
  const option = optionOf(property, id);
  if (!option) throw noSuchOption();
  const to = asLine(name);
  if (to !== "" && to !== option.name) pages.setUp(databaseId, { ...setting, field: "name", to });
  if (colour !== undefined && colour !== (option.colour ?? null)) {
    pages.setUp(databaseId, { ...setting, field: "colour", to: colour });
  }
  if (part !== undefined && part !== option.part) {
    pages.setUp(databaseId, { ...setting, field: "part", to: part });
    // Last in its new part, unless it is told where.
    pages.setUp(databaseId, { ...setting, field: "position", to: positionAtEnd(property) });
  }
  if (before === undefined) return;
  const now = propertyIn(pages, databaseId, propertyId);
  for (const [each, position] of placed(now, id, before)) {
    pages.setUp(databaseId, { ...setting, id: each, field: "position", to: position });
  }
}

/** Takes a value away, also from the rows that have it. */
export function removeOptionOf(
  pages: TogetherPages,
  databaseId: string,
  propertyId: string,
  id: string,
): void {
  const setting = { type: "setup", of: "option", in: propertyId, id, field: "there" } as const;
  pages.setUp(databaseId, { ...setting, to: null });
}

/** Puts a new View after the others. Unless it is told which, it shows every Property that isn't hidden. */
export function addViewTo(
  pages: TogetherPages,
  databaseId: string,
  { shown, ...asked }: Omit<Parameters<typeof newView>[0], "shown"> & { shown?: string[] },
): View {
  const setup = pages.setup(databaseId);
  const all = shown ?? shownAtFirst(setup);
  const view = newView({ ...asked, shown: all }, viewPositionAtEnd(setup), randomUUID());
  const { id } = view;
  const edit = pages.setUp(databaseId, {
    type: "setup",
    of: "view",
    id,
    field: "there",
    to: view,
  });
  return edit.to as View;
}

/** Changes what is given of a View, where that is something else than it has. */
export function changeViewOf(
  pages: TogetherPages,
  databaseId: string,
  id: string,
  {
    name = "",
    before,
    shown,
    column,
    ...others
  }: Omit<Asked<"changeView">, "databaseId" | "viewId">,
): void {
  const setup = pages.setup(databaseId);
  const view = setup.views.find((each) => each.id === id);
  if (!view) throw noSuchView();
  const setting = { type: "setup", of: "view", id } as const;
  const to = asLine(name);
  if (to !== "" && to !== view.name) pages.setUp(databaseId, { ...setting, field: "name", to });
  const settings = {
    ...others,
    ...(shown ? { shown: withDeleted(setup, view.shown, shown) } : {}),
    ...(column ? withColumn(view, column) : {}),
  };
  for (const [field, value] of Object.entries(settings)) {
    if (value === undefined || isDeepStrictEqual(value, view[field as keyof View])) continue;
    pages.setUp(databaseId, { ...setting, field, to: value } as SetupChange);
  }
  if (before === undefined) return;
  for (const [each, position] of viewPlaced(setup, id, before)) {
    pages.setUp(databaseId, { ...setting, id: each, field: "position", to: position });
  }
}

/** These, with the Properties in the Trash that the View showed: they come back where they were. */
function withDeleted(
  { properties }: Pick<DatabaseSetup, "properties">,
  was: readonly string[],
  shown: readonly string[],
): string[] {
  const all = [...shown];
  for (const [at, id] of was.entries()) {
    if (all.includes(id) || !properties.some((each) => each.id === id && each.deleted)) continue;
    const before = was.slice(0, at).findLast((each) => all.includes(each));
    all.splice(before === undefined ? 0 : all.indexOf(before) + 1, 0, id);
  }
  return all;
}

export function removeViewOf(pages: TogetherPages, databaseId: string, id: string): void {
  pages.setUp(databaseId, { type: "setup", of: "view", id, field: "there", to: null });
}
