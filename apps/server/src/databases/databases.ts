// What the person does to a Database besides its rows' Pages: its Properties,
// its rows' values, and the way back from each. All of it is a change to a
// Page, so it goes through `Pages`, and with it into the history. Each open
// Database is followed here: its setup and values, one delta for each act.

import { randomUUID } from "node:crypto";
import type {
  databaseContract,
  DatabaseDelta,
  DatabaseSnapshot,
  LeftAlone,
  Property,
  RowValues,
  StoredValue,
} from "@loom/contract";
import { freeName, nameTrouble, newSetup, typeNames } from "@loom/databases";
import type { z } from "zod";
import type { Database } from "../db/database.ts";
import { LiveStream } from "../live-stream.ts";
import { PageError } from "../pages/page-error.ts";
import type { ChangedBy, PageChanged, Pages } from "../pages/pages.ts";
import {
  noSuchProperty,
  pagesWithValue,
  setupOf,
  valuesOf,
  valuesOfRows,
} from "./database-table.ts";

type Asked<Call extends "addProperty" | "changeProperty"> = z.infer<
  NonNullable<(typeof databaseContract)[Call]["~orpc"]["inputSchema"]>
>;

/** The single changes an act made. */
interface Did {
  changes: number[];
}

/** A window that was away for longer takes the whole Database again. */
const deltasKept = 64;

export class Databases {
  readonly #db: Database;
  readonly #pages: Pages;
  readonly #followed = new Map<string, LiveStream<DatabaseSnapshot, DatabaseDelta>>();

  constructor({ db, pages }: { db: Database; pages: Pages }) {
    this.#db = db;
    this.#pages = pages;
    pages.onChanged((changed) => this.#tell(changed));
  }

  /** A Database's setup and what its rows hold, then all that changes. */
  follow(databaseId: string, resumeFrom: string | undefined, signal?: AbortSignal) {
    if (!setupOf(this.#db, databaseId)) {
      throw new PageError("not-found", `There's no Database ${databaseId}`);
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
        if (edit.of === "property" && edit.field === "there" && edit.to) {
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

  /** Adds a Property after the others, and at the end of a View when one is named. */
  addProperty(
    { databaseId, name = "", type, view }: Asked<"addProperty">,
    by: ChangedBy,
  ): Did & { property: Property } {
    return this.#pages.together(by, (pages) => {
      const setup = pages.setup(databaseId);
      const trouble = nameTrouble(name, setup.properties);
      if (trouble !== null) throw new PageError("conflict", trouble);
      const property: Property = {
        id: randomUUID(),
        position: Math.max(-1, ...setup.properties.map(({ position }) => position)) + 1,
        name: name.trim() || freeName(typeNames[type], setup.properties),
        type,
        deleted: false,
      };
      pages.setUp(databaseId, {
        type: "setup",
        of: "property",
        id: property.id,
        field: "there",
        to: property,
      });
      if (view !== undefined) {
        const shown = setup.views.find(({ id }) => id === view)?.shown ?? [];
        const to = [...shown, property.id];
        pages.setUp(databaseId, { type: "setup", of: "view", id: view, field: "shown", to });
      }
      return { changes: pages.changes(), property };
    });
  }

  changeProperty(
    { databaseId, propertyId, name = "" }: Asked<"changeProperty">,
    by: ChangedBy,
  ): Did {
    return this.#pages.together(by, (pages) => {
      const property = pages.setup(databaseId).properties.find(({ id }) => id === propertyId);
      if (!property) throw noSuchProperty();
      const to = name.trim();
      if (to !== "" && to !== property.name) {
        const change = {
          type: "setup",
          of: "property",
          id: propertyId,
          field: "name",
          to,
        } as const;
        pages.setUp(databaseId, change);
      }
      return { changes: pages.changes() };
    });
  }

  /** Has rows hold these values, all or none; null empties one. */
  setValues(
    rows: readonly { page: string; values: Record<string, StoredValue | null> }[],
    by: ChangedBy,
  ): Did {
    return this.#pages.together(by, (pages) => {
      for (const { page, values } of rows) {
        for (const [property, value] of Object.entries(values)) {
          pages.setValue(page, property, value);
        }
      }
      return { changes: pages.changes() };
    });
  }

  /** Takes back what single changes did, but for what was changed again since: that is named. */
  takeBack(
    changes: readonly number[],
    by: ChangedBy,
  ): Did & { left: { page: string; left: LeftAlone[] }[] } {
    return this.#pages.together(by, (pages) => {
      const left = pages.takeBack({ changes: new Set(changes) });
      return {
        changes: pages.changes(),
        left: [...left].flatMap(([page, each]) => (each.length > 0 ? [{ page, left: each }] : [])),
      };
    });
  }

  setup(databaseId: string) {
    return setupOf(this.#db, databaseId);
  }

  /** What one row holds, by Property. */
  values(pageId: string): RowValues {
    return valuesOf(this.#db, pageId);
  }

  /** The same for every row of a Database that holds anything. */
  valuesOfRows(databaseId: string): Map<string, RowValues> {
    return new Map(valuesOfRows(this.#db, databaseId).map(({ page, values }) => [page, values]));
  }
}

/** The changes after which a row holds something else than before, as its Database shows it. */
const bringsValues: ReadonlySet<string> = new Set(["made", "moved", "value"]);
