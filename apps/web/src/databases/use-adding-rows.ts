// How a View makes new rows: with what it asks of its rows, so that they fit it, and where its
// layout has a place for them (layout.ts). New opens one to be written; in a table and a
// list they are also typed one after the other (use-naming.ts).

import {
  everyTemplateOf,
  firstDay,
  templatesOf,
  type Day,
  type Page,
  type Property,
} from "@loom/contract";
import {
  groupNamed,
  titleNameOf,
  valueInColumn,
  valueOfNew,
  valuesOverTemplate,
  type GivenValues,
  type ThisPage,
} from "@loom/databases";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useRef } from "react";
import type { AddRow } from "../blocks/use-block-changes.ts";
import { openToday, useDailyNotes } from "../daily-notes/daily-notes-query.ts";
import type { OpenDatabase } from "./database-query.ts";
import type { Layout, NewPlace, Stands } from "./layout.ts";
import type { Naming } from "./new-row.tsx";
import { discardUnwritten } from "./new-rows.ts";
import { makeRow } from "./row-changes.ts";
import { useShownRows } from "./shown-rows.ts";
import { cardsOf } from "./use-board-columns.ts";
import { useNaming, type Start } from "./use-naming.ts";
import type { RowsOfView } from "./use-view-rows.ts";
import type { ViewHandle } from "./view-changes.ts";
import type { OnDashboard } from "./view-dashboard.tsx";

/** With a Template it starts from that, with null from none, else from what every row starts from. */
type From = Page | null | undefined;

export interface NewRows {
  /** The Templates a row can start from, and the one every row does. */
  templates: readonly Page[];
  every: Page | undefined;
  /** What New does. */
  startNew: (at: HTMLElement, template?: From) => void;
  /** Opens one in this column or Group; null where the Database takes none. */
  startIn: ((column: string, at: HTMLElement, template?: From) => void) | null;
  /** Opens one on this day; null there too. */
  startOn: ((day: Day, at: HTMLElement) => void) | null;
  /** Adds one without opening it; null there too. */
  add: AddRow | null;
  /** Has new ones typed where they will stand. */
  typeNew: (at: HTMLElement, start?: Start) => void;
  /** The one that gets its title. */
  naming: Naming | null;
  /** What a row holds from the View and the Template every one starts from. */
  values: () => GivenValues;
  /** Folds a column or a Group open. */
  unfold: (column: string) => void;
}

export function useAddingRows({
  page,
  pages,
  database,
  view,
  change,
  today,
  layout,
  stands,
  rows,
  narrow,
  mayAdd,
  firstValue,
  thisPage,
  tile,
  openRow,
}: ViewHandle & {
  /** The Database's Page. */
  page: Page;
  pages: readonly Page[];
  database: OpenDatabase;
  today: Day;
  layout: Layout;
  stands: Stands;
  rows: RowsOfView;
  narrow: boolean;
  /** Whether the Database takes new rows. */
  mayAdd: boolean;
  /** What Tab goes on to from a new row's title, if anything. */
  firstValue: Property | undefined;
  /** The Page in whose text it stands. */
  thisPage: ThisPage | undefined;
  /** The dashboard it is a tile of, whose filter counts here too. */
  tile: Pick<OnDashboard, "view" | "page"> | undefined;
  openRow: (row: Page) => void;
}): NewRows {
  const queryClient = useQueryClient();
  const router = useRouter();
  const keepsDailyNotes = useDailyNotes()?.databaseId === page.id;
  const { setup, valuesOf } = database;
  const templates = templatesOf(pages, { databaseId: page.id });
  const every = everyTemplateOf(templates, page.id, setup);
  const heldBy = (template: Page | null) => (template ? valuesOf(template.id) : {});
  /** What a new row holds besides what its Template does. */
  const newValues = (template: Page | null): GivenValues => ({
    ...(tile && valuesOverTemplate(setup, tile.view, today, heldBy(template), tile.page)),
    ...valuesOverTemplate(setup, view, today, heldBy(template), thisPage),
  });
  /** What puts a row into a Group; undefined where nothing does, or there are none. */
  const valueInGroup = (id: string) =>
    stands.groups ? valueOfNew(stands.groups, groupNamed(stands.groups, id, {}), today) : undefined;
  /** What a new row holds so that it stands there. */
  const heldAt = ({ column, day }: NewPlace): GivenValues => {
    if (stands.on && day) return { [stands.on.id]: day };
    if (column === undefined) return {};
    if (stands.columns) return { [stands.columns.id]: valueInColumn(column) };
    const value = valueInGroup(column);
    return stands.groups && value !== undefined ? { [stands.groups.by.id]: value } : {};
  };
  /** The person is at this new row, which stays where it was made. */
  const cameToNew = (made: Page, { column }: NewPlace, after?: string) =>
    rows.cameToNew(
      made,
      stands.groups && column !== undefined ? (valueInGroup(column) ?? null) : undefined,
      after,
    );

  const isOpening = useRef(false);
  /** Makes a row and opens it, to be written there. It goes again if nothing is (new-rows.ts). */
  const open = async (at: HTMLElement, place: NewPlace, template: From = every ?? null) => {
    // A second press on New means the same row.
    if (isOpening.current) return;
    isOpening.current = true;
    const here = router.state.location.pathname;
    const made = await makeRow(queryClient, page, "", {
      template,
      values: { ...newValues(template), ...heldAt(place) },
      opensFrom: at,
    });
    isOpening.current = false;
    if (!made) return;
    // Whoever went on to something else meanwhile is at that.
    if (router.state.location.pathname !== here)
      return void discardUnwritten(queryClient, router, made.id);
    cameToNew(made, place);
    openRow(made);
  };
  const { naming, start: typeNew } = useNaming(
    async (title, pressed, { column, parent, after, under }) => {
      const template = every ?? null;
      const { nesting } = rows;
      const made = await makeRow(queryClient, page, title, {
        template,
        values: {
          ...newValues(template),
          ...heldAt({ column }),
          ...(nesting && parent !== undefined ? { [nesting.by.id]: [parent] } : {}),
        },
        under: under ?? after,
      });
      if (made) {
        // However many are typed one after the other, all of them show.
        const { most: asked, show } = useShownRows.getState();
        const of = column === undefined ? view.id : cardsOf(view.id, column);
        const atOnce = column === undefined ? rows.atOnce : rows.inGroupAtOnce;
        show(of, (asked[of] ?? atOnce) + 1);
      }
      // Whoever left it for something else is at that.
      if (made && pressed) cameToNew(made, { column }, after);
      return made;
    },
    firstValue,
    titleNameOf(setup),
  );

  const unfold = (column: string) => {
    if (!view.folded.some((id) => id === column)) return;
    change({ folded: view.folded.filter((id) => id !== column) });
  };
  const startNew: NewRows["startNew"] = (at, template) => {
    // A day has at most one note.
    if (keepsDailyNotes && template === undefined) return void openToday(router);
    const used = template === undefined ? (every ?? null) : template;
    const values = { ...heldBy(used), ...newValues(used) };
    const place = layout.placeOfNew?.(values, { view, stands, today, narrow, rows }) ?? {};
    if (place.day) useShownRows.getState().goTo(view.id, firstDay(place.day)!);
    if (place.column !== undefined && !place.staysFolded) unfold(place.column);
    void open(at, place, template);
  };
  const isOpen = mayAdd && !keepsDailyNotes;
  return {
    templates,
    every,
    startNew,
    startIn: isOpen
      ? (column, at, template) => {
          unfold(column);
          void open(at, { column }, template);
        }
      : null,
    startOn: isOpen ? (day, at) => void open(at, { day }) : null,
    add: isOpen
      ? (title, values) =>
          void makeRow(queryClient, page, title, {
            template: every ?? null,
            values: { ...newValues(every ?? null), ...values },
          })
      : null,
    typeNew,
    naming,
    values: () => newValues(every ?? null),
    unfold,
  };
}
