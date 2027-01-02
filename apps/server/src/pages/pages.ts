// Pages: the server owns every document. Tabs, phones and agents hand it their
// changes; it puts them in order, keeps each with who made it and when, and
// passes it on (docs/adr/0008-pages-live-in-looms-database.md). Every change
// goes through `#change`, which saves it with all that follows from it in one
// transaction (save-steps.ts) and tells those who watch once that has worked.
//
// A deleted Page keeps its row, in the Trash (`src/trash`): it is in no list
// and can't be changed, but for what a window that had it open still sends, so
// that no typing is lost.
//
// What a window sends has a number of its own, so that it is made once, however
// often it is sent (`page_copies`).

import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { Fragment, Node } from "@tiptap/pm/model";
import { Step } from "@tiptap/pm/transform";
import {
  between,
  titleColumn,
  deletedName,
  directlyIn,
  everyTemplateOf,
  imageTypeOf,
  insideOf,
  isTemplate,
  movePage,
  pagesAbove,
  pagesFromTheTop,
  pageTitle,
  pagesUnder,
  placeOfTarget,
  positionOnTop,
  partOf,
  stylePartNames,
  withStylePart,
  workspaceStateFacts,
  type DatabaseSetup,
  type Day,
  type LeftAlone,
  type LinkTarget,
  type MovedPage,
  type MoveTarget,
  type OpenedVersion,
  type Page,
  type PageAuthor,
  type PageChange,
  type PageEdit,
  type PageGlance,
  type PageOpening,
  type PagePlace,
  type PartPlace,
  type PageSendBlocks,
  type PageSnapshot,
  type PageStyle,
  type PageTarget,
  type PageVersion,
  type Property,
  type RowValues,
  type SetupEdit,
  type StoredValue,
  type StyleEdit,
  type StylePart,
  type Workspace,
} from "@loom/contract";
import { t } from "@loom/language";
import {
  emptyPage,
  evened,
  formatAfter,
  glanceAt,
  migratePage,
  blockCode,
  openingOf,
  pageMigrations,
  pageSchema,
  pagesLinkedIn,
  readPage,
  stepAtEnd,
  stepsBeside,
  stepsBetween,
  syncedIn,
  type PageDoc,
  type PageMigration,
  withSynced,
} from "@loom/pages";
import { withAtEnd } from "@loom/pages/passages";
import {
  titleNameOf,
  converted,
  fittingValue,
  hasOptions,
  isMirror,
  linksThrough,
  isStamp,
  listIn,
  oneCalled,
  optionNamed,
  optionOf,
  propertiesOf,
  refitted,
  sameValue,
  settled,
  settledSince,
  statusOf,
  followingFrom,
  isDone,
  movedAlong,
  typeName,
  waitingFor,
  waitsOf,
  type GivenValues,
} from "@loom/databases";
import {
  dailyDatabase,
  isTakenDay,
  keepDailyNotesIn,
  refuseTakenDay,
} from "../daily-notes/daily-table.ts";
import type { Database, WriteTransaction } from "../db/database.ts";
import { forThePerson } from "../settings/for-the-person.ts";
import {
  changeSetup,
  everyDatabase,
  filesOfRow,
  forgetProperty,
  alongInTrash,
  dropLostOtherSides,
  linkBehind,
  rowsLinking,
  linksWithin,
  nextId,
  linkTrouble,
  noSuchOption,
  noSuchProperty,
  pageIsDatabase,
  pagesNaming,
  pagesWithValue,
  homeIn,
  propertyOf,
  putSetup,
  putValue,
  refuseLinks,
  rowsAway,
  rowsHolding,
  setupOf,
  valueOf,
  valuesKept,
  valuesOf,
  viewNamed,
  type SetupChange,
} from "../databases/database-table.ts";
import { LiveList } from "../live-list.ts";
import { LiveStream } from "../live-stream.ts";
import { dayAt } from "../today.ts";
import { titlesFrom, titlesRetold, type TitleOf } from "./filled-titles.ts";
import {
  dropLostProperties,
  dropLostRows,
  pageInTrash,
  putInTrash,
  takeFromTrash,
  type Deletion,
} from "../trash/trash-table.ts";
import { changeFrom, type ChangeRow } from "./change-row.ts";
import {
  copiesOf,
  insideCopy,
  titleOfCopy,
  withIdsOfTheirOwn,
  type IdsInCopy,
  type ToCopy,
} from "./copy-page.ts";
import { copyRepeats } from "../repeats/repeated-rows.ts";
import { linkNameIn } from "./link-names.ts";
import { PageError } from "./page-error.ts";
import { PageHistory, type MadeBy, type PageAsKept, type ValueChanged } from "./page-history.ts";
import {
  namePart,
  partsFrom,
  partsOf,
  partsOfPage,
  putParts,
  type KeptPart,
} from "./page-parts.ts";
import {
  eachOnce,
  keyOf,
  leftOf,
  othersWrote,
  takenBackTogether,
  type AboutPage,
  type Elsewhere,
  type PageSince,
} from "./page-undo.ts";
import { keepHeld, saveSteps } from "./save-steps.ts";
import { stillRefused } from "./still-refused.ts";

export interface PagesOptions {
  db: Database;
  hasProject: (id: string) => boolean;
  workspace: (id: string) => Workspace | undefined;
  now: () => number;
  /** When Loom last went back to a backup. Default: never. */
  restoredAt?: number | null;
  /** From format 1 on. Default: this build's. */
  migrations?: readonly PageMigration[];
}

interface PageRow {
  id: string;
  project_id: string;
  workspace_id: string | null;
  parent_id: string | null;
  position: number;
  title: string;
  icon: string | null;
  doc: string;
  format: number;
  version: number;
  created_at: number;
  updated_at: number;
  /** The ids of the Pages it links to, as JSON. */
  links_to: string;
  /** The blocks of its text that links lead to (`PagePart`), as JSON; null where there are none. */
  parts: string | null;
  /** The entry of the Trash it went with; null for one that is there with its Project alone. */
  trashed_with: string | null;
  /** 1 for a Database. */
  database: number;
  /** 1 for one that takes all the width there is. */
  wide: number;
  /** 1 for one the person locked. */
  locked: number;
  /** 1 for a Custom block. */
  block: number;
  /** How it looks (`PageStyle`), as JSON; null where that is as the Theme has it. */
  style: string | null;
  /** The id of the nearest Template it is or is in. */
  template: string | null;
}

/** The same with what is kept elsewhere. */
type KeptRow = PageRow & Pick<PageAsKept, "values" | "setup">;

/** A single change as far as it says whose it is. */
type KeptChange = { id: number; turn: string | null };

type ListedRow = Omit<PageRow, "doc" | "format" | "version">;

const linkedIds = `(SELECT json_group_array(to_page ORDER BY to_page) FROM page_links
  WHERE from_page = pages.id) AS links_to`;
const listed = `id, project_id, workspace_id, parent_id, position, title, icon, created_at, updated_at,
  trashed_with, template, wide, locked, block, style, ${linkedIds}, ${partsOfPage} AS parts, ${pageIsDatabase} AS database`;

const fromRow = (row: ListedRow): Page => ({
  id: row.id,
  projectId: row.project_id,
  workspaceId: row.workspace_id,
  parentId: row.parent_id,
  position: row.position,
  title: row.title,
  icon: row.icon,
  database: row.database === 1,
  wide: row.wide === 1,
  ...(row.locked === 1 ? { locked: true } : {}),
  ...(row.block === 1 ? { block: true } : {}),
  ...(row.style === null ? {} : { style: JSON.parse(row.style) as PageStyle }),
  ...(row.template === null ? {} : { template: row.template }),
  linksTo: JSON.parse(row.links_to) as string[],
  ...partsFrom(row.parts),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/** Who hands a change in, and from which open copy. */
export interface ChangedBy extends MadeBy {
  client: string | null;
  /** The how manieth change of that copy it is, when it may be sent again. */
  nth?: number | undefined;
}

/** What to change: the text by steps on its newest version, or what is beside it. */
export type Edit =
  /** `synced` where it only follows from what was written in a synced block in another Page. */
  | { type: "steps"; steps: readonly Step[]; synced?: true }
  | { type: "value"; property: string; value: StoredValue | null; settled?: true | undefined }
  | SetupChange
  | { type: "title"; title: string }
  | { type: "icon"; icon: string | null }
  | ({ type: "style" } & StylePart)
  | { type: "moved"; to: MoveTarget };

/** A change as it was saved, and what the Page is after it. */
interface Saved {
  page: Page;
  /** The text, where it is another now, and as it was for a Page that was there. */
  doc?: Node;
  docBefore?: Node;
  version: number;
  change: PageChange;
  /** Whether the history lists other Versions with it. */
  startsVersion: boolean;
  /** Whether it links to other Pages than before. */
  relinked: boolean;
  /** Other Pages whose place it changed. */
  along: readonly Page[];
  /**
   * Whether it is no part of the act: of a row that is away (`#saveAway`), or of another Page
   * with a synced block that was written in. Undo of the act brings that along by itself.
   */
  away?: true;
}

/** What was taken from an open copy, as its row keeps it (`page_copies`). */
interface CopyRow {
  page_id: string;
  taken: number;
  change_id: number | null;
  ended: number;
}

/**
 * Makes one change inside the transaction of `#change`, and what follows from it for the
 * rows, but for those in `passOver`.
 */
type Changing = (
  pageId: string,
  edit: Edit,
  by: ChangedBy,
  passOver?: ReadonlySet<string>,
) => Saved;
/** The same, by whoever is at work. */
type Settling = (pageId: string, edit: Edit, passOver?: ReadonlySet<string>) => void;

/** A new Page: its place, on top of what is there, and what it says. */
export type NewPage = PagePlace & {
  title?: string | undefined;
  icon?: string | null | undefined;
  wide?: boolean | undefined;
  /** Whether it is a Custom block, which has its code in `doc`. */
  block?: boolean | undefined;
  style?: PageStyle | undefined;
  doc?: Node | undefined;
  /** For a Database: how it is set up. */
  setup?: DatabaseSetup | undefined;
  /**
   * For a Database made for daily notes: the Date that says which day each is for. It
   * keeps them from now on, unless another one does.
   */
  dayProperty?: string | undefined;
  /** For a row: what it holds, whatever a Template says; null for nothing. */
  values?: Readonly<Record<string, StoredValue | null>> | undefined;
  /** Whether a Date it says nothing for stays empty, also one that Loom puts today in. */
  asGiven?: boolean | undefined;
  /** Whether it is a Template itself: only directly in a Database or in a Project. */
  template?: boolean | undefined;
  /**
   * The Template it starts from. Undefined for a row is the one every new row of its
   * Database starts from, null none.
   */
  from?: string | null | undefined;
  /** Whether `from` may be any Page, which it then is a copy of with all its rows. */
  copiesAny?: boolean | undefined;
  /**
   * Whether it is written on, now or later: what `doc` says goes after the text of that
   * Template, not in its place, and one for every new row that is a Database is passed over.
   */
  addsToTemplate?: boolean | undefined;
  /** Of a copy: its id, and what the Page held that it is one of. */
  id?: string | undefined;
  copied?: RowValues | undefined;
  /** Of a copy: the blocks of its text that links lead to. */
  parts?: readonly KeptPart[] | undefined;
  /** Where it stands, unless on top. */
  position?: number | undefined;
  /** Of one from a Loom file: whether the person locked it, and since when it is there and as it is. */
  locked?: boolean | undefined;
  createdAt?: number | undefined;
  updatedAt?: number | undefined;
  /** From a Template: the title that a row without its own gets, by what it holds. */
  titled?: TitleOf | undefined;
};
/** Makes one Page inside the transaction of `#change`, as it is told. */
type Making = (page: NewPage, by: ChangedBy) => Saved;

type RowValuesGiven = Readonly<Record<string, StoredValue | null>>;

/** How rows get values as part of a change; the other side of a link goes to the rows it is kept in. */
interface Giving {
  /** What was given so far. */
  given: Saved[];
  /** Whether it is another value than before. */
  setValue: (pageId: string, propertyId: string, value: StoredValue | null) => boolean;
  /** With what follows from them. */
  giveValues: (pageId: string, values: RowValuesGiven) => Record<string, StoredValue | null>;
  /**
   * Has the rows that wait for those that were given another end so far begin after that,
   * where their Database wants it. Once, after all that is given. Answers with their ids.
   */
  settle: () => string[];
}

/** The changes to Pages that are made together, by one author (`Pages.together`, `Pages.give`). */
export interface TogetherPages {
  /** Makes a Page, and says which Template it was made from, if it was. */
  create(page: NewPage): Page & { from?: Page };
  /** Where so many new Pages stand that go on top of a place together: the first one first. */
  onTop(place: PagePlace, many: number): number[];
  write(pageId: string, steps: readonly Step[]): void;
  retitle(pageId: string, title: string): void;
  setIcon(pageId: string, icon: string | null): void;
  setStyle(pageId: string, change: StylePart): void;
  /** Moves a Page; a row takes along what fits its new Database. Answers with the names of the Properties whose values stay behind. */
  move(pageId: string, to: PageTarget): string[];
  /** Changes one setting of a Database, and with it what its rows hold where that has to follow. */
  setUp(databaseId: string, change: SetupChange): SetupEdit;
  /** How a Database is set up by now. */
  setup(databaseId: string): DatabaseSetup;
  /** The rows that someone gave a value for a Property since its change `from`. */
  givenSince(propertyId: string, from: number): ReadonlySet<string>;
  /**
   * Has every other row hold what it did before that change, wherever it is: for a Property
   * that is again of the type it had then.
   */
  giveBackOfType(propertyId: string, from: number): void;
  /**
   * Takes back what these turns changed in each Page, or these single changes, and
   * nothing anyone else did: its text and all it has beside it. Whether the Page
   * is there at all is for whoever asks (src/undo). Answers with what was left
   * alone in each.
   */
  takeBack(ours: Ours): Map<string, LeftAlone[]>;
  /** How many times a row's value was changed so far; a Template is no row. */
  rowsChanged(): number;
}

/** Changes that bring values as they are: nothing follows from them. */
export interface BringingPages extends TogetherPages {
  /** Has a row hold this for a Property; nothing changes when it does already. */
  setValue(pageId: string, propertyId: string, value: StoredValue | null): void;
  /** The ids of the single changes made so far. */
  changes(): number[];
}

/** Changes in which someone gives rows values. All that was changed is known once they end (`Gave`). */
export interface GivingPages extends TogetherPages {
  /**
   * Has a row hold what someone gives it, and what its rules and the Dates that go by one of
   * these make of it. Answers with that.
   */
  giveValues(
    pageId: string,
    values: Readonly<Record<string, StoredValue | null>>,
  ): Record<string, StoredValue | null>;
}

/** What an act did in which rows were given values. */
export interface Gave<T> {
  did: T;
  /** The ids of its single changes. */
  changes: number[];
  /** The rows that moved on because they wait for those that were given something. */
  along: string[];
}

/**
 * What is to be taken back: turns, by Page, or single changes. `going` says which Pages go
 * into the Trash right after, by how all that are there stand then.
 */
type Ours =
  | {
      turns: ReadonlyMap<string, ReadonlySet<string>>;
      going: (there: readonly Page[]) => readonly string[];
    }
  | {
      changes: ReadonlySet<number>;
      /** Pages that went into the Trash for it: nothing in them goes back. */
      gone?: readonly string[];
    };

/** One change that was made to a Page, and what the Page is after all of them. */
export interface PageChanged {
  page: Page;
  edit: PageEdit;
  by: PageAuthor;
  /** The text before it, for a change to that. */
  textBefore: Node | undefined;
}

/** What an Undo has to change in a Page, and what is known to name it when it stays. */
type Back = [pageId: string, edit: Edit, about: AboutPage];

/** What a turn did to a Page, as far as its changes are kept. */
export interface ChangedInTurn {
  pageId: string;
  /** Whether it made the Page. */
  made: boolean;
  /** Whether it changed how a Database is set up. */
  setUp: boolean;
  /** Whether each of its changes only followed from one to its Database's setup. */
  settled: boolean;
  /** When its first change was. */
  at: number;
}

/** How often a list hears that a Page's text changes, while it does. */
const listEveryMs = 60_000;

/** The Properties whose values a row holds itself, unlike the other side of a link. */
const keptIn = (setup: Pick<DatabaseSetup, "properties">) =>
  propertiesOf(setup).filter((each) => !isMirror(each));

/** A Page that was opened: those who watch it, and while any do its document, read already. */
interface Watched {
  stream: LiveStream<PageSnapshot, PageChange>;
  doc?: { version: number; node: Node };
}

export class Pages {
  readonly live: LiveList<Page>;
  readonly #db: Database;
  readonly #hasProject: PagesOptions["hasProject"];
  readonly #workspace: PagesOptions["workspace"];
  readonly #now: () => number;
  readonly #restoredAt: number | null;
  readonly #format: number;
  readonly #history: PageHistory;
  readonly #watched = new Map<string, Watched>();
  /** When each Page last changed, as the lists were told. */
  readonly #toldAt = new Map<string, number>();
  /** New Pages that go again if nothing is written in them, each with the last change of what made it. */
  readonly #drafts = new Map<string, number>();
  readonly #trashListeners = new Set<(page: Page) => void>();
  readonly #changeListeners = new Set<(changed: readonly PageChanged[]) => void>();
  readonly #forgottenListeners = new Set<(databaseId: string) => void>();

  constructor(options: PagesOptions) {
    this.#db = options.db;
    this.#hasProject = options.hasProject;
    this.#workspace = options.workspace;
    this.#now = options.now;
    this.#restoredAt = options.restoredAt ?? null;
    const migrations = options.migrations ?? pageMigrations;
    this.#format = formatAfter(migrations);
    this.#history = new PageHistory(this.#db, migrations);
    this.live = new LiveList(() => this.list(), { bunch: 200 });
    if (this.#db.readOnly) return;
    this.#migrate(migrations);
    this.#history.keepFormat();
  }

  /** Every Page but those in the Trash, without its text, the oldest first. */
  list(): Page[] {
    return this.#rows(`NOT ${pageInTrash}`).map(fromRow);
  }

  /** One of them. */
  find(pageId: string): Page | undefined {
    return this.#there(pageId)[0];
  }

  /** What a Page says now. */
  read(pageId: string): Node {
    return this.#docOf(this.#row(pageId));
  }

  /** The same, for a change that was made against this version of it: null when it has another by now. */
  readAt(
    pageId: string,
    {
      version,
      restoredAt = this.#restoredAt,
    }: { version: number; restoredAt?: number | null | undefined },
  ): Node | null {
    const row = this.#row(pageId);
    this.#refuseInTrash(row);
    return row.version === version && restoredAt === this.#restoredAt ? this.#docOf(row) : null;
  }

  /** What a link in a text is called now. */
  linkName(to: LinkTarget): string {
    return this.#linkName(to);
  }

  /** The id of a block in its text, for links to it. */
  namePart(pageId: string, place: PartPlace): string {
    const part = this.#db.write((tx) =>
      namePart(tx, pageId, this.#docOf(this.#readableRow(pageId)), place),
    );
    if (part === null) throw new PageError("conflict", () => t("refused.pages.noBlock"));
    this.#tellLists(fromRow(this.#row(pageId)));
    return part;
  }

  /** Where that block is now, and what it says; null when it is gone. */
  partAt(pageId: string, partId: string): PartPlace | null {
    const part = partsOf(this.#db, pageId).find(({ id }) => id === partId);
    return part && part.at !== null ? { at: part.at, words: part.words } : null;
  }

  /** What a card shows of each of these, but for one in the Trash or that this build can't read. */
  glances(pageIds: readonly string[]): PageGlance[] {
    const nameOf = (to: LinkTarget) => this.#linkName(to);
    return this.#textsOf(pageIds).map(({ id, doc, style }) => {
      const glance = { id, ...glanceAt(doc, nameOf) };
      const cover = style?.cover?.of;
      if (cover?.type === "picture") {
        return { ...glance, picture: { id: cover.id, name: cover.name } };
      }
      if (glance.picture) return glance;
      const held = filesOfRow(this.#db, id).find(({ name }) => imageTypeOf(name) !== null);
      return { ...glance, picture: held ?? null };
    });
  }

  /** The same for what a feed shows. */
  openings(pageIds: readonly string[]): PageOpening[] {
    return this.#textsOf(pageIds).map(({ id, doc: whole }) => {
      const { doc, goesOn } = openingOf(whole);
      return { id, doc: doc && (doc.toJSON() as PageDoc), goesOn };
    });
  }

  /** What a Custom block runs, null while it has no code and for any other Page. */
  codeOf(pageId: string): string | null {
    const [text] = this.find(pageId)?.block ? this.#textsOf([pageId]) : [];
    return text ? blockCode(text.doc) : null;
  }

  #textsOf(pageIds: readonly string[]): { id: string; doc: Node; style: PageStyle | undefined }[] {
    return pageIds.flatMap((id) => {
      if (this.#there(id).length === 0) return [];
      const row = this.#row(id);
      if (row.format !== this.#format) return [];
      return { id, doc: this.#docOf(row), style: fromRow(row).style };
    });
  }

  /**
   * The Pages in the Trash by the entry they are in, the one that was deleted
   * itself before those inside it. Of a Project's, those that were deleted
   * before it are in entries of their own.
   */
  removed(): Map<string, Page[]> {
    const entries = Map.groupBy(
      this.#rows(pageInTrash),
      (row) => row.trashed_with ?? row.project_id,
    );
    return new Map(
      [...entries].map(([id, rows]) => [
        id,
        pagesFromTheTop(rows.map(fromRow)).map(({ page }) => page),
      ]),
    );
  }

  /** Calls `listener` with each Page that changes while it is in the Trash: its place, or its title. */
  onChangeInTrash(listener: (page: Page) => void): void {
    this.#trashListeners.add(listener);
  }

  /** Calls `listener` with all the changes that were made together, once they are kept. */
  onChanged(listener: (changed: readonly PageChanged[]) => void): void {
    this.#changeListeners.add(listener);
  }

  /**
   * Calls `listener` with each Database that was deleted for good, and with that of each
   * Property that was by itself.
   */
  onForgotten(listener: (databaseId: string) => void): void {
    this.#forgottenListeners.add(listener);
  }

  #rows(where: string, ...params: (string | null)[]): ListedRow[] {
    return this.#db.all<ListedRow>(
      `SELECT ${listed} FROM pages WHERE ${where} ORDER BY created_at, rowid`,
      ...params,
    );
  }

  /** Makes a Page, on top of what is there. */
  create(
    {
      under,
      draft,
      ...page
    }: NewPage & { under?: string | undefined; draft?: boolean | undefined },
    by: ChangedBy,
  ): Page {
    const made = this.#create({ under, ...page }, by);
    if (draft) {
      const last = this.#db.get<{ id: number }>("SELECT max(id) AS id FROM page_changes")!;
      this.#drafts.set(made.id, last.id);
    }
    return made;
  }

  #create({ under, ...page }: NewPage & { under?: string | undefined }, by: ChangedBy): Page {
    return this.#change((change, _tx, make) => {
      const giving = this.#giving(change, by);
      const position = under === undefined ? undefined : this.#positionUnder(under, page);
      const made = this.#start(
        make,
        position == null ? page : { ...page, position },
        this.#templateFor(page),
        by,
        giving.giveValues,
      );
      giving.settle();
      if (under === undefined || position !== null) return made;
      // No number is left between the two, so all of them are counted anew.
      change(made.id, { type: "moved", to: { beside: under, edge: "after" } }, by);
      return fromRow(this.#row(made.id));
    });
  }

  /** A place right under a Page: null when there is none left, undefined when that isn't there. */
  #positionUnder(pageId: string, where: PagePlace): number | null | undefined {
    const place = this.#placeOf({ in: where });
    const there = this.#db.all<Pick<Page, "id" | "position">>(
      `SELECT id, position FROM pages WHERE ${isIn(place)} ORDER BY position`,
      ...idsOf(place),
    );
    const at = there.findIndex(({ id }) => id === pageId);
    if (at === -1) return undefined;
    return between(there[at]!.position, there[at + 1]?.position) ?? null;
  }

  /**
   * The same from a Template, where it starts from one: with all that is in it, but its
   * title, unless that takes something from each row.
   */
  #start(
    make: Making,
    { values, ...asked }: NewPage,
    template: Page | undefined,
    by: ChangedBy,
    give: Giving["giveValues"],
  ): Page {
    // The other side of a link is kept in other rows, which need this one to be there.
    const isElsewhere = ([id]: [string, unknown]) => {
      const property = propertyOf(this.#db, id)?.property;
      return property !== undefined && isMirror(property);
    };
    const all = Object.entries(values ?? {});
    const elsewhere = all.filter(isElsewhere);
    const own = values && Object.fromEntries(all.filter((each) => !isElsewhere(each)));
    const made = this.#startItself(make, { ...asked, values: own }, template, by);
    if (elsewhere.length > 0) give(made.id, Object.fromEntries(elsewhere));
    return made;
  }

  /** The same with only what the row itself holds. */
  #startItself(
    make: Making,
    { asGiven = false, ...given }: NewPage,
    template: Page | undefined,
    by: ChangedBy,
  ): Page {
    const page = { ...given, asGiven };
    if (!template) return make(page, by).page;
    const says = page.doc && !isEmpty(page.doc) ? page.doc : undefined;
    const held = this.#toCopy(template);
    const { copies, ids } = copiesOf(held);
    const [top, ...inside] = copies;
    const isBeside = template.parentId === page.parentId;
    const home = isBeside && page.parentId !== null ? setupOf(this.#db, page.parentId) : null;
    // A row's number is its own.
    for (const { id, type } of home?.properties ?? []) if (type === "id") delete top!.copied[id];
    const made = make(
      {
        ...page,
        values: page.values && this.#asInCopy(page.values, held[0]!.values, top!.copied),
        id: top!.id,
        icon: page.icon ?? template.icon,
        wide: page.wide ?? template.wide,
        block: page.block ?? template.block,
        style: page.style ? { ...template.style, ...page.style } : template.style,
        doc: !says
          ? readPage(top!.doc)
          : page.addsToTemplate
            ? withAtEnd(readPage(top!.doc), says.children)
            : says,
        parts: says && !page.addsToTemplate ? [] : top!.parts,
        setup: top!.setup ?? undefined,
        copied: isBeside ? top!.copied : {},
        ...(page.title || page.template || !isBeside || !isTemplate(template)
          ? {}
          : { titled: this.titlesFrom(template) }),
      },
      by,
    ).page;
    for (const each of inside) make(insideCopy(each, made), by);
    if (!isTemplate(template)) this.#db.write((tx) => copyRepeats(tx, ids));
    return made;
  }

  /** What a Template calls the rows made from it, where its title takes something from each. */
  titlesFrom(template: Page): TitleOf | undefined {
    const looked = { pages: () => this.list(), today: dayAt(this.#now()) };
    return titlesFrom(this.#db, template, looked) ?? undefined;
  }

  /**
   * What a new row is given, with the links that its Template `held` too as they are in
   * the copy: a View has them beside its own. One that the row can't have is left out, as
   * it is where nothing is given.
   */
  #asInCopy(
    given: NonNullable<NewPage["values"]>,
    held: RowValues,
    copied: RowValues,
  ): NewPage["values"] {
    return Object.fromEntries(
      Object.entries(given).map(([id, value]) => {
        const property = propertyOf(this.#db, id)?.property;
        if (property?.type !== "pages" || !Array.isArray(value)) return [id, value];
        const [before, after] = [listIn(held[id]), listIn(copied[id])];
        const can = new Set(linksWithin(this.#db, property, after));
        const links = value.map((link) =>
          before.includes(link) ? after[before.indexOf(link)]! : link,
        );
        return [id, links.filter((link) => !after.includes(link) || can.has(link))];
      }),
    );
  }

  /** The Template a new Page starts from, if it does from any. */
  #templateFor(page: NewPage): Page | undefined {
    const { from, copiesAny, parentId, template, setup, doc, addsToTemplate = false } = page;
    if (from === null) return undefined;
    if (from !== undefined) {
      if (setup) throw new PageError("invalid", () => t("refused.pages.templateSays"));
      if (!copiesAny) return this.#template(from);
      const row = this.#row(from);
      this.#refuseInTrash(row);
      return fromRow(row);
    }
    const around = parentId === null || template || setup ? null : setupOf(this.#db, parentId);
    if (around?.everyTemplate === undefined) return undefined;
    const every = everyTemplateOf(this.#there(around.everyTemplate), parentId!, around);
    // A Database has no text, so such a one is no start for a row that has some.
    const isWritten = addsToTemplate || (doc !== undefined && !isEmpty(doc));
    return every?.database && isWritten ? undefined : every;
  }

  #template(pageId: string): Page {
    const template = this.find(pageId);
    if (template && isTemplate(template)) return template;
    throw new PageError("not-found", () => t("refused.pages.noTemplate"));
  }

  /** A Page with everything inside it, but for the rows of its Databases where those stay behind. */
  #toCopy(page: Page, { withRows = true } = {}): ToCopy[] {
    const under = this.#rows(
      `NOT ${pageInTrash} AND id IN (
         WITH RECURSIVE under (id) AS (
           SELECT ? UNION SELECT pages.id FROM pages JOIN under ON pages.parent_id = under.id
         ) SELECT id FROM under)`,
      page.id,
    ).map(fromRow);
    const copied = new Map([[page.id, page]]);
    for (const each of pagesUnder(under, page.id)) {
      const holder = copied.get(each.parentId!);
      if (holder && (withRows || !holder.database || isTemplate(each))) copied.set(each.id, each);
    }
    return [...copied.values()].map((each) => {
      const row = this.#readableRow(each.id);
      const doc = this.#docOf(row).toJSON() as PageDoc;
      return {
        page: each,
        doc,
        values: row.values ?? {},
        setup: row.setup ?? null,
        parts: partsOf(this.#db, each.id),
      };
    });
  }

  /**
   * Makes a Template that is a copy of a Page: a row's in its Database, any other Page's
   * in its Project. What only that one row is about stays behind, its Status and its days,
   * and so do the rows of each Database that is copied.
   */
  saveAsTemplate(pageId: string, by: ChangedBy): Page {
    return this.#change((_change, _tx, make) => {
      const row = this.#row(pageId);
      this.#refuseInTrash(row);
      const page = fromRow(row);
      const [home] = this.#there(page.parentId);
      const setup = home?.database ? setupOf(this.#db, home.id) : null;
      const [top, ...inside] = withIdsOfTheirOwn(this.#toCopy(page, { withRows: false }));
      const { copied } = top!;
      for (const { id, type } of setup?.properties ?? []) {
        if (type === "status" || type === "date" || type === "id") delete copied[id];
      }
      const made = make(
        {
          ...(setup ? insideOf(home!) : directlyIn(page.projectId)),
          id: top!.id,
          title: page.title,
          icon: page.icon,
          wide: page.wide,
          block: page.block,
          style: page.style,
          doc: readPage(top!.doc),
          parts: top!.parts,
          setup: top!.setup ?? undefined,
          copied: setup ? copied : {},
          template: true,
        },
        by,
      ).page;
      for (const each of inside) make(insideCopy(each, made), by);
      return made;
    });
  }

  /**
   * Makes a copy of a Page with everything inside it, right after it: a row with all its
   * values but its ID, a Database with its rows. The ids say what in it was copied from what.
   */
  duplicate(pageId: string, by: ChangedBy): { page: Page; ids: IdsInCopy } {
    return this.#change((_change, _tx, make) => {
      const row = this.#row(pageId);
      this.#refuseInTrash(row);
      const page = fromRow(row);
      const { projectId, workspaceId, parentId } = page;
      const beside = this.#db.all<Pick<Page, "position" | "title">>(
        `SELECT position, title FROM pages
         WHERE ${isIn(page)} AND NOT ${pageInTrash} ORDER BY position`,
        ...idsOf(page),
      );
      const next = beside.find(({ position }) => position > page.position);
      const { copies, ids } = copiesOf(this.#toCopy(page));
      const [top, ...inside] = copies;
      const home = parentId === null ? null : setupOf(this.#db, parentId);
      for (const { id, type } of home?.properties ?? []) {
        if (type === "id") delete top!.copied[id];
      }
      const made = make(
        {
          ...insideCopy(top!, page),
          projectId,
          workspaceId,
          parentId,
          title: titleOfCopy(
            page.title,
            beside.map(({ title }) => title),
          ),
          // With no number left between the two, the newer one of a number is after it.
          position: between(page.position, next?.position) ?? page.position,
        },
        by,
      ).page;
      for (const each of inside) make(insideCopy(each, made), by);
      return { page: made, ids };
    });
  }

  /**
   * Fills a Page that says nothing yet with what is in a Template. Its title and its values
   * stay; without a title it gets the one that the Template has for such a row.
   */
  startFrom(pageId: string, templateId: string, by: ChangedBy): { changes: number[] } {
    return this.#change((change, tx, make, made) => {
      const row = this.#row(pageId);
      this.#refuseInTrash(row);
      const page = fromRow(row);
      const text = this.#docOf(row);
      if (row.database || !isEmpty(text)) {
        throw new PageError("conflict", () => t("refused.pages.notEmpty"));
      }
      const template = this.#template(templateId);
      // First, as each change tells of the Page as it is by then.
      if (template.wide) this.setWide(pageId, true);
      if (template.block) tx.run("UPDATE pages SET block = 1 WHERE id = ?", pageId);
      const [top, ...inside] = withIdsOfTheirOwn(this.#toCopy(template), pageId);
      const { doc, setup: to, copied, parts } = top!;
      if (to) {
        change(pageId, { type: "setup", of: "database", id: pageId, field: "there", to }, by);
      } else {
        const steps = stepsBetween(text, readPage(doc));
        if (steps.length > 0) change(pageId, { type: "steps", steps }, by);
        putParts(tx, pageId, parts);
      }
      if (row.icon === null && template.icon !== null) {
        change(pageId, { type: "icon", icon: template.icon }, by);
      }
      for (const part of stylePartNames) {
        if (page.style?.[part] || !template.style?.[part]) continue;
        change(pageId, { type: "style", ...partOf(template.style, part) }, by);
      }
      if (row.parent_id !== null && row.parent_id === template.parentId) {
        const held = valuesOf(this.#db, pageId);
        const around = setupOf(this.#db, row.parent_id);
        const { given, settle } = this.#giving(change, by);
        for (const property of around ? propertiesOf(around) : []) {
          const value = this.#along(property, property, copied[property.id] ?? null);
          if (value === null || held[property.id] !== undefined) continue;
          if (isTakenDay(this.#db, page, property.id, value)) continue;
          given.push(change(pageId, { type: "value", property: property.id, value }, by));
        }
        settle();
        const title =
          row.title.trim() === "" && !page.template
            ? this.titlesFrom(template)?.(valuesOf(this.#db, pageId))
            : undefined;
        if (title) change(pageId, { type: "title", title }, by);
      }
      for (const each of inside) make(insideCopy(each, page), by);
      return { changes: idsOfChanges(made) };
    });
  }

  /**
   * Makes several changes, to one Page or many: all of them, or none when `work` throws. What
   * rows hold is brought as it is, as by an import, a Repeat, an Undo or a Version: no other
   * row moves along with it (docs/adr/0022).
   */
  together<T>(by: ChangedBy, work: (pages: BringingPages) => T): T {
    return this.#act(by, (pages) => work(pages));
  }

  /**
   * The same where someone gives rows values. Once `work` is done, the rows that wait for
   * those move along with them, as part of the act.
   */
  give<T>(by: ChangedBy, work: (pages: GivingPages) => T): Gave<T> {
    return this.#act(by, (pages, settle) => {
      const did = work(pages);
      const along = settle();
      return { did, changes: pages.changes(), along };
    });
  }

  #act<T>(
    by: ChangedBy,
    work: (pages: BringingPages & GivingPages, settle: Giving["settle"]) => T,
  ): T {
    return this.#change((change, _tx, make, made) => {
      const { setValue, giveValues, settle } = this.#giving(change, by);
      const pages: BringingPages & GivingPages = {
        create: (page) => {
          const template = this.#templateFor(page);
          return {
            ...this.#start(make, page, template, by, giveValues),
            ...(template ? { from: template } : {}),
          };
        },
        onTop: (place, many) => {
          const next = this.#nextOnTop(this.#placeOf({ in: place }));
          return Array.from({ length: many }, (_, index) => next - (many - 1 - index));
        },
        write: (pageId, steps) => {
          if (steps.length > 0) change(pageId, { type: "steps", steps }, by);
        },
        retitle: (pageId, title) => void change(pageId, { type: "title", title }, by),
        setIcon: (pageId, icon) => void change(pageId, { type: "icon", icon }, by),
        setStyle: (pageId, to) => void change(pageId, { type: "style", ...to }, by),
        move: (pageId, to) => this.#moveRow(pageId, to, (id, edit) => change(id, edit, by)),
        setValue: (pageId, property, value) => void setValue(pageId, property, value),
        giveValues,
        setUp: (databaseId, setting) => {
          const set = () => change(databaseId, setting, by).change.edit as SetupEdit;
          if (setting.of === "property" && setting.field === "deleted") {
            for (const along of alongInTrash(this.#db, setting.id, setting.to)) {
              change(along.databaseId, { ...setting, id: along.id }, by);
            }
            return set();
          }
          if (setting.of !== "property" || setting.field !== "name") return set();
          return this.#renamed(databaseId, set, (pageId, title) => {
            change(pageId, { type: "title", title }, by);
          });
        },
        setup: (databaseId) => {
          const setup = setupOf(this.#db, databaseId);
          if (!setup)
            throw new PageError("not-found", () =>
              t("refused.pages.noDatabase", { id: databaseId }),
            );
          return setup;
        },
        givenSince: (propertyId, from) =>
          new Set(
            [...this.#history.heldBefore(propertyId, from)].flatMap(([row, held]) =>
              held === null ? row : [],
            ),
          ),
        giveBackOfType: (propertyId, from) =>
          this.#giveBackOfType(propertyId, from, (pageId, edit) => void change(pageId, edit, by)),
        takeBack: (ours) =>
          this.#takeBack(
            ours,
            (pageId, edit, passOver) => change(pageId, edit, by, passOver).change.edit,
          ),
        changes: () => idsOfChanges(made),
        rowsChanged: () =>
          made.filter(
            ({ page, change: { edit }, away }) =>
              edit.type === "value" && !away && !isTemplate(page),
          ).length,
      };
      return work(pages, settle);
    });
  }

  /** Has rows hold values as part of a change. */
  #giving(change: Changing, by: ChangedBy): Giving {
    const given: Saved[] = [];
    const giving: Giving = {
      given,
      setValue: (pageId, property, value) => {
        const page = fromRow(this.#row(pageId));
        const mirror = propertyOf(this.#db, property);
        if (mirror && isMirror(mirror.property)) {
          const others = this.#otherSide(page, mirror, value);
          for (const { page: row, values } of others) giving.giveValues(row, values);
          return others.length > 0;
        }
        const before = valueOf(this.#db, pageId, property);
        const held = this.#valueFor(page, property, value, before);
        if (sameValue(held, before)) return false;
        given.push(change(pageId, { type: "value", property, value: held }, by));
        return true;
      },
      giveValues: (pageId, values) => {
        const changed = Object.entries(values).flatMap(([property, value]) =>
          giving.setValue(pageId, property, value) ? property : [],
        );
        const follows = this.#follows(fromRow(this.#row(pageId)), {
          held: valuesOf(this.#db, pageId),
          given: Object.keys(values),
          changed,
        });
        for (const [property, value] of Object.entries(follows)) {
          giving.setValue(pageId, property, value);
        }
        return follows;
      },
      settle: () => {
        const along = [...this.#movedAlong(given)];
        const { giveValues } = this.#giving(change, this.#alongWith(by));
        for (const [pageId, values] of along) giveValues(pageId, values);
        return along.map(([pageId]) => pageId);
      },
    };
    return giving;
  }

  /** What Loom says it did to the one row isn't what it did to those that move along with it. */
  #alongWith(by: ChangedBy): ChangedBy {
    const { reason } = by;
    if (reason?.type !== "did") return by;
    const what = forThePerson(this.#db, () => t("server.history.movedAlong"));
    return { ...by, reason: { ...reason, what } };
  }

  /**
   * What other rows hold once this one has these for the other side of a link: each that
   * comes to it links here, in place of what it linked to if that is one Page at most, and
   * each that goes no more.
   */
  #otherSide(
    page: Page,
    { property, databaseId, takenBack }: NonNullable<ReturnType<typeof propertyOf>>,
    value: StoredValue | null,
  ): { page: string; values: RowValuesGiven }[] {
    const behind = linkBehind(this.#db, databaseId, property);
    if (takenBack || property.deleted || databaseId !== page.parentId || !behind) {
      throw noSuchProperty();
    }
    const before = rowsLinking(this.#db, behind, page);
    const fitting = fittingValue(property, value, before);
    if (fitting === undefined) throw this.#misfit(property, value);
    const now = listIn(fitting);
    const come = now.filter((row) => !before.includes(row));
    const trouble = linkTrouble(this.#db, { linksTo: behind.databaseId }, come, page);
    if (trouble) throw trouble;
    return linksThrough(behind.property, page.id, {
      before,
      now,
      linksOf: (row) => listIn(valueOf(this.#db, row, behind.property.id)),
    });
  }

  /** What of a row Loom sets along with what someone gave it (`followingFrom`). */
  #follows(
    page: Page,
    given: Omit<Parameters<typeof followingFrom>[1], "today" | "homeOf">,
  ): Record<string, StoredValue | null> {
    const setup =
      page.parentId === null || page.template !== undefined
        ? null
        : setupOf(this.#db, page.parentId);
    if (!setup) return {};
    const today = dayAt(this.#now());
    const values = followingFrom(setup, { ...given, today, homeOf: homeIn(this.#db) });
    // A day whose daily note is there already keeps that one.
    return Object.fromEntries(
      Object.entries(values).filter(([id, value]) => !isTakenDay(this.#db, page, id, value)),
    );
  }

  /** The new days of the rows that wait for some of those that were changed, by their ids. */
  #movedAlong(given: readonly Saved[]): Map<string, GivenValues> {
    const changed = given.flatMap(({ page, change: { edit }, away }) =>
      edit.type === "value" && !away && !isTemplate(page) ? [{ page, edit }] : [],
    );
    const all = new Map<string, GivenValues>();
    for (const [databaseId, edits] of Map.groupBy(changed, ({ page }) => page.parentId)) {
      const setup = databaseId === null ? null : setupOf(this.#db, databaseId);
      const waits = setup && waitsOf(setup, databaseId!);
      if (!setup || !waits?.moves) continue;
      const { from, until } = waits.moves;
      const dated = edits.filter(({ edit }) => [from.id, until?.id].includes(edit.property));
      if (dated.length === 0) continue;
      const known = new Map<string, RowValues>();
      const held = (id: string) => {
        if (!known.has(id)) known.set(id, valuesOf(this.#db, id));
        return known.get(id)!;
      };
      /** What each held before the first change of it. */
      const heldBefore = new Map<string, RowValues>();
      for (const { page, edit } of dated.toReversed()) {
        const { [edit.property]: _now, ...others } = heldBefore.get(page.id) ?? held(page.id);
        const before = edit.before ?? null;
        heldBefore.set(page.id, before === null ? others : { ...others, [edit.property]: before });
      }
      const rows = rowsHolding(this.#db, databaseId!, waits.by.id).filter((row) => !row.isTemplate);
      const links = new Map(rows.map(({ page, value }) => [page, { [waits.by.id]: value ?? [] }]));
      const waiting = waitingFor(
        rows.map(({ page }) => ({ id: page })),
        waits.by,
        (id) => links.get(id)!,
      );
      const along = movedAlong(waits.moves, {
        given: heldBefore,
        waiting,
        valuesOf: held,
        isDone: (id) => isDone(setup, held(id)),
      });
      for (const [id, values] of along) all.set(id, values);
    }
    return all;
  }

  /** Gives a Property another name, and so the titles of Templates that take its value. */
  #renamed(
    databaseId: string,
    rename: () => SetupEdit,
    retitle: (pageId: string, title: string) => void,
  ): SetupEdit {
    const templates = this.#rows(
      `parent_id = ? AND template = id AND title LIKE '%{%' AND NOT ${pageInTrash}`,
      databaseId,
    );
    if (templates.length === 0) return rename();
    let renamed: SetupEdit | undefined;
    const retold = titlesRetold(this.#db, databaseId, templates, () => (renamed = rename()));
    for (const { id, title } of retold) retitle(id, title);
    return renamed!;
  }

  /** A value as this row or Template would hold it, whose Database has to have the Property. */
  #valueFor(
    page: Pick<Page, "id" | "parentId" | "template">,
    propertyId: string,
    value: StoredValue | null,
    /** What it holds now: a link that is there may stay, whatever became of its Page. */
    before: StoredValue | null = null,
  ): StoredValue | null {
    const found = propertyOf(this.#db, propertyId);
    const isThere = found && !found.takenBack && !found.property.deleted;
    // What is the other side of a link is kept in other rows (`#otherSide`).
    if (!isThere || found.databaseId !== page.parentId || isMirror(found.property)) {
      throw noSuchProperty();
    }
    const fitting = fittingValue(found.property, value, before);
    // Its number came with the row, and stays.
    const isOther = found.property.type === "id" && !sameValue(value, before);
    if (fitting === undefined || isOther) throw this.#misfit(found.property, value);
    if (found.property.type === "pages") {
      const links = listIn(fitting).filter((id) => !listIn(before).includes(id));
      const trouble = linkTrouble(this.#db, found.property, links, page);
      if (trouble) throw trouble;
    }
    return settledIn(page, found.property, fitting);
  }

  #misfit(property: Property, value: StoredValue | null): PageError {
    if (hasOptions(property.type)) return noSuchOption();
    if (property.type === "id") {
      return new PageError("invalid", () => t("refused.databases.idValue"));
    }
    if (property.type === "formula") {
      return new PageError("invalid", () => t("refused.databases.formulaValue"));
    }
    if (property.type === "button") {
      return new PageError("invalid", () => t("refused.databases.buttonValue"));
    }
    if (isStamp(property)) {
      return new PageError("invalid", () => t("refused.databases.stampValue"));
    }
    if (property.type === "pages" && Array.isArray(value)) {
      return new PageError("invalid", () => t("refused.databases.onePage"));
    }
    return new PageError("invalid", () =>
      t("refused.databases.notOfType", { type: typeName(property.type) }),
    );
  }

  /**
   * Has a row hold only what its Database still has: a value that was deleted goes, one of
   * a Property that is of another type now becomes that, and a Task gets a status. For a
   * row that came in, or got back what it held once.
   */
  #settle(
    pageId: string,
    change: Settling,
    setups = new Map<string, DatabaseSetup | null>(),
  ): void {
    const page = fromRow(this.#row(pageId));
    const databaseId = page.parentId;
    if (databaseId === null || this.#isInTrash(pageId)) return;
    if (!setups.has(databaseId)) setups.set(databaseId, setupOf(this.#db, databaseId));
    const setup = setups.get(databaseId);
    if (!setup) return;
    const kept = valuesKept(this.#db, pageId);
    const today = dayAt(this.#now());
    for (const property of propertiesOf(setup)) {
      const held = kept.get(property.id) ?? null;
      const now = this.#withId(page, property, refittedIn(page, property, held, today));
      // A day whose daily note was made meanwhile keeps that one.
      const value = isTakenDay(this.#db, page, property.id, now) ? null : now;
      if (!sameValue(held, value)) change(pageId, settling(property, value));
    }
  }

  /**
   * The same after another change, for every row it is about but for those in `passOver`.
   * Also for a row that is away: what it holds always goes by what its Database has now,
   * so nobody has to know later what it was kept for.
   */
  #settleAfter(
    databaseOrRow: string,
    { edit }: PageChange,
    change: Settling,
    passOver?: ReadonlySet<string>,
  ): void {
    if (edit.type === "moved") return this.#settle(databaseOrRow, change);
    if (edit.type !== "setup" || (edit.of !== "property" && edit.of !== "option")) return;
    const propertyId = edit.of === "option" ? edit.in : edit.id;
    const { property, takenBack = true } = propertyOf(this.#db, propertyId) ?? {};
    if (!property || takenBack || property.deleted) return;
    const settle = (
      fittedTo: (held: StoredValue | null) => StoredValue | null = (held) => held,
    ) => {
      const rows = [
        ...rowsHolding(this.#db, databaseOrRow, propertyId, { byAge: property.type === "id" }),
        ...rowsAway(this.#db, databaseOrRow, propertyId),
      ];
      for (const { page, ...row } of rows) {
        if (passOver?.has(page)) continue;
        const fitting = fittedTo(row.value);
        const value =
          fitting === null && row.isTemplate
            ? null
            : this.#withId({ id: page }, property, settled(property, fitting));
        if (!sameValue(row.value, value)) change(page, settling(property, value));
      }
    };
    if (edit.field === "type") {
      const today = dayAt(this.#now());
      const known = new Map<string, StoredValue | null>();
      return settle((held) => {
        const key = JSON.stringify(held);
        if (!known.has(key)) {
          const value = converted(edit.before, edit.to, held, today);
          // Of values that are gone the rows lose only those, and a Task keeps its part.
          const ofItsOwn = value === undefined && edit.before.type === edit.to.type;
          known.set(key, ofItsOwn ? held : (value ?? null));
        }
        return known.get(key)!;
      });
    }
    const optionGoes = edit.of === "option" && edit.field === "there" && !edit.to;
    if (
      optionGoes ||
      (comesOrGoes(edit) && (property.type === "status" || property.type === "id"))
    ) {
      settle();
    }
  }

  /** The number of a row for an ID: the one it has, or else the next. Any other value as it is. */
  #withId(
    page: Pick<Page, "id" | "template">,
    { id, type }: Property,
    value: StoredValue | null,
  ): StoredValue | null {
    return type === "id" && value === null && !isTemplate(page) ? nextId(this.#db, id) : value;
  }

  /**
   * Gives values that are back to the rows that lost them, wherever those are: `options`
   * has the change that took each away. A value that is there again without that, as with
   * an old Version, isn't given to any. Answers with the rows someone else filled in since.
   */
  #giveBack(
    propertyId: string,
    options: ReadonlyMap<string, number>,
    isOurs: (change: ValueChanged) => boolean,
    change: Settling,
  ): string[] {
    const { property } = propertyOf(this.#db, propertyId)!;
    const lostIn = ({ id, settled: followed, before, value }: ValueChanged) =>
      [...options].flatMap(([option, from]) =>
        followed && id >= from && has(before, option) && !has(value, option) ? [option] : [],
      );
    const filledIn: string[] = [];
    for (const [page, changes] of this.#settledFrom(propertyId, Math.min(...options.values()))) {
      const held = valueOf(this.#db, page, propertyId);
      const since = changes.slice(changes.findLastIndex((each) => !each.settled) + 1);
      const back = since.flatMap(lostIn);
      const mayHold = property.options!.filter(({ id }) => back.includes(id) || has(held, id));
      const all = [...since.map(({ before }) => before), held];
      const value = back.length > 0 ? settledSince({ ...property, options: mayHold }, all) : held;
      if (!sameValue(held, value)) change(page, settling(property, value));
      const lost = changes.findIndex((each) => lostIn(each).some((id) => !has(value, id)));
      const isFilledIn =
        lost !== -1 && changes.slice(lost).some((each) => !each.settled && !isOurs(each));
      if (isFilledIn) filledIn.push(page);
    }
    return filledIn;
  }

  /**
   * The same for a Property that is again of the type it had before its change `from`:
   * each row that nobody gave a value since holds what it held then, but for those in
   * `passOver`.
   */
  #giveBackOfType(
    propertyId: string,
    from: number,
    change: Settling,
    passOver?: ReadonlySet<string>,
  ): void {
    const { property } = propertyOf(this.#db, propertyId)!;
    for (const [page, held] of this.#history.heldBefore(propertyId, from)) {
      if (held === null || passOver?.has(page)) continue;
      const value = settledIn(fromRow(this.#row(page)), property, held.value);
      if (!sameValue(valueOf(this.#db, page, propertyId), value)) {
        change(page, settling(property, value));
      }
    }
  }

  /** The changes of each row whose value followed from the setup of a Property from its change `from` on. */
  #settledFrom(propertyId: string, from: number): Map<string, ValueChanged[]> {
    const rows = this.#history.settledSince(propertyId, from);
    return this.#history.valueChanges(propertyId, rows);
  }

  /**
   * Moves a Page. From one Database to another a row takes the value of each Property
   * that has the same name and type there; a value of a Choice, Tags or a Status goes by
   * its name. What it held is kept and unseen, for when it comes back. Answers with
   * the names of the Properties whose values have no place where it is now.
   */
  #moveRow(pageId: string, to: PageTarget, change: Settling): string[] {
    const row = this.#row(pageId);
    const { parent_id: from } = row;
    const place = this.#placeOf(to);
    const left: string[] = [];
    const setup = from !== null && from !== place.parentId ? setupOf(this.#db, from) : null;
    if (setup) {
      const kept = valuesKept(this.#db, pageId);
      const moved = { ...fromRow(row), ...place };
      const carried = this.#carried(keptIn(setup), (id) => kept.get(id) ?? null, moved);
      left.push(...carried.left);
      for (const [property, value] of carried.values) {
        if (sameValue(value, kept.get(property) ?? null)) continue;
        change(pageId, { type: "value", property, value });
      }
    }
    change(pageId, { type: "moved", to });
    return left;
  }

  /**
   * What a row from elsewhere holds where `page` says it is now, by the Properties there that
   * are called as its own were: null for those it held nothing for. `left` names its
   * Properties whose values, or a part of them, have no place there.
   */
  #carried(
    from: readonly Property[],
    heldFor: (propertyId: string) => StoredValue | null,
    page: Pick<Page, "id" | "parentId" | "template">,
  ): { values: [propertyId: string, value: StoredValue | null][]; left: string[] } {
    const there = page.parentId === null ? null : setupOf(this.#db, page.parentId);
    const values: [string, StoredValue | null][] = [];
    const left: string[] = [];
    for (const property of from) {
      // Its number is one of that Database: here the row gets another, back there its own again.
      if (property.type === "id") continue;
      const alike = there ? keptIn(there).filter(({ type }) => type === property.type) : [];
      const same = alike.find(({ id }) => id === property.id) ?? oneCalled(alike, property.name);
      const held = heldFor(property.id);
      const along = same ? this.#along(property, same, held) : null;
      const value = same && isTakenDay(this.#db, page, same.id, along) ? null : along;
      const all = Array.isArray(held) ? listIn(value).length === held.length : value !== null;
      if (held !== null && !all) left.push(property.name);
      // Nothing of a value that has no place there; what the row held there before stays then.
      if (same && (held === null || value !== null)) values.push([same.id, value]);
    }
    return { values, left };
  }

  /**
   * The same for a row out of a Loom file that comes into `place`, from a Database with these
   * Properties (`NewPage.copied`).
   */
  carriedTo(
    parentId: string | null,
    { from, held }: { from: readonly Property[]; held: RowValues },
  ): { copied: RowValues; left: string[] } {
    const { values, left } = this.#carried(
      keptIn({ properties: [...from] }),
      (id) => held[id] ?? null,
      {
        id: "",
        parentId,
      },
    );
    return {
      copied: Object.fromEntries(
        values.flatMap(([id, value]) => (value === null ? [] : [[id, value]])),
      ),
      left,
    };
  }

  /** What of a value another Database's Property can hold, null for nothing. */
  #along(from: Property, to: Property, held: StoredValue | null): StoredValue | null {
    if (held === null) return null;
    if (hasOptions(from.type)) {
      const ids = [held].flat().flatMap((id) => {
        const option = optionOf(from, id);
        return (option && optionNamed(to, option.name)?.id) ?? [];
      });
      return fittingValue(to, to.type === "tags" ? ids : (ids[0] ?? null)) ?? null;
    }
    if (from.type !== "pages") return held;
    return fittingValue(to, linksWithin(this.#db, to, listIn(held))) ?? null;
  }

  /** What a Property that is gone for good was called. */
  #lastNameOf(propertyId: string): string {
    const edits = this.#db.all<{ edit: string }>(
      `SELECT edit FROM page_changes
       WHERE page_id IN (SELECT page_id FROM databases) AND instr(edit, ?) > 0 ORDER BY id DESC`,
      propertyId,
    );
    for (const { edit: json } of edits) {
      const edit = JSON.parse(json) as PageEdit;
      let setup: DatabaseSetup | null | undefined;
      if (edit.type === "made") setup = edit.content?.setup;
      else if (edit.type !== "setup") continue;
      else if (edit.of === "database") setup = edit.field === "there" ? edit.to : undefined;
      else if (edit.of === "property" && edit.id === propertyId) {
        if (edit.field === "name") return edit.to;
        if (edit.field === "there") return (edit.to ?? edit.before)?.name ?? "";
      }
      const property = setup?.properties.find(({ id }) => id === propertyId);
      if (property) return property.name;
    }
    return "";
  }

  #linkName(to: LinkTarget): string {
    return linkNameIn(this.#db, to) ?? (to.kind === "file" ? "" : deletedName[to.kind]);
  }

  #takeBack(
    ours: Ours,
    make: (pageId: string, edit: Edit, passOver?: ReadonlySet<string>) => PageEdit,
  ): Map<string, LeftAlone[]> {
    const left = new Map<string, LeftAlone[]>();
    /** What of a Database is back, and the name it got. */
    const isBack: CameBack[] = [];
    const linkName = (to: LinkTarget) => this.#linkName(to);
    /** The texts as they were when it was found out what goes back in them. */
    const texts = new Map<string, Node>();
    const change: Settling = (pageId, asked, passOver) => {
      let edit = asked;
      const was = texts.get(pageId);
      const now = was && edit.type === "steps" ? this.#docOf(this.#row(pageId)) : was;
      // What another Page got back may have come into a synced block of this one by now.
      if (edit.type === "steps" && was && now && !now.eq(was)) {
        const steps = stepsBeside(now, was, withSteps(was, edit.steps));
        if (steps.length === 0) return;
        edit = { ...edit, steps };
      }
      // One in the Trash goes by the name it has there.
      const name = comesBack(edit) && (edit.to === false ? this.#nameOf(edit) : edit.to.name);
      make(pageId, edit, passOver);
      if (!comesBack(edit) || !name) return;
      isBack.push({ databaseId: pageId, edit, name, now: this.#nameOf(edit) });
    };
    const edits: Back[] = [];
    const moves: Back[] = [];
    /** The change that each setting goes back to before. */
    const from = new Map<string, number>();
    const pages = [...this.#oursByPage(ours)];
    const there = pages.filter(([pageId]) => !this.#isInTrash(pageId));
    if (there.length === 0) for (const [pageId] of pages) this.#refuseInTrash(this.#row(pageId));
    const toTakeBack = new Map<string, { since: PageSince; about: AboutPage }>();
    for (const [pageId, { from: first, isOurs }] of pages) {
      if (this.#isInTrash(pageId)) {
        left.set(pageId, [{ what: "trash" }]);
        continue;
      }
      const about = {
        linkName,
        nameOf: (id) =>
          id === titleColumn
            ? titleNameOf(setupOf(this.#db, pageId) ?? {})
            : (propertyOf(this.#db, id)?.property.name ?? this.#lastNameOf(id)),
        optionNameOf: (propertyId, id) => this.#nameOf({ of: "option", id, in: propertyId }),
        viewNameOf: (id) => this.#nameOf({ of: "view", id }),
        views: () => setupOf(this.#db, pageId)?.views ?? [],
        properties: () => setupOf(this.#db, pageId)?.properties ?? [],
        hasTemplates: () => this.#rows("parent_id = ? AND template = id", pageId).length > 0,
        othersFilledIn: (id, optionId) => this.#othersFilledIn(id, first, ours, optionId),
      } satisfies AboutPage;
      const row = this.#readableRow(pageId);
      texts.set(pageId, this.#docOf(row));
      const since = this.#history.since(row, first, isOurs);
      toTakeBack.set(pageId, { since, about });
    }
    for (const [pageId, back] of takenBackTogether(toTakeBack, this.#elsewhere(ours))) {
      const { about } = toTakeBack.get(pageId)!;
      for (const edit of back.edits) edits.push([pageId, edit, about]);
      if (back.move) moves.push([pageId, back.move, about]);
      left.set(pageId, back.left);
      for (const [setting, id] of back.from) from.set(setting, id);
    }
    // A value needs its Property, and a Property its Database.
    const inTurn = edits.toSorted(([, a], [, b]) => turnOf(a) - turnOf(b));
    /** The rows that get a value of their own back, by Property: another type of that needn't look at them. */
    const getBack = new Map<string, Set<string>>();
    for (const [pageId, edit] of edits) {
      if (edit.type !== "value") continue;
      getBack.set(edit.property, (getBack.get(edit.property) ?? new Set()).add(pageId));
    }
    /** The Properties whose type is still to go back: what goes with that waits for it. */
    const typed = new Set(
      edits.flatMap(([, edit]) => (edit.type === "setup" && edit.field === "type" ? edit.id : [])),
    );
    const isWaiting = (edit: Edit) => typed.has(typeBehind(edit) ?? "");
    const back: Settling = (pageId, edit) => {
      if (isWaiting(edit)) throw new PageError("conflict", () => t("refused.databases.otherType"));
      change(pageId, edit, edit.type === "setup" ? getBack.get(edit.id) : undefined);
      if (edit.type === "setup" && edit.field === "type") typed.delete(edit.id);
    };
    const stayed: Back[] = [];
    for (const each of [inTurn, moves]) stayed.push(...this.#takenOneByOne(each, back));
    for (const [pageId, edit, about] of stayed) {
      // The type is named, and what only followed from it says no more than that.
      const isSaid = isWaiting(edit) && (edit.type !== "value" || edit.settled);
      if (!isSaid) left.get(pageId)!.push(leftOf(edit, about));
    }
    this.#nameAgain(isBack, left, change);
    for (const [, edit] of edits) {
      if (edit.type !== "setup" || edit.field !== "type" || typed.has(edit.id)) continue;
      this.#giveBackOfType(edit.id, from.get(keyOf(edit))!, change, getBack.get(edit.id));
    }
    const options = isBack.flatMap(({ databaseId, edit }) =>
      edit.of === "option" ? [{ databaseId, property: edit.in, edit }] : [],
    );
    for (const some of Map.groupBy(options, ({ property }) => property).values()) {
      const { databaseId, property } = some[0]!;
      const lost = new Map(some.map(({ edit }) => [edit.id, from.get(keyOf(edit))!]));
      const filledIn = this.#giveBack(property, lost, inAnyOf(ours), change);
      for (const row of filledIn.filter((id) => !left.has(id))) {
        left.get(databaseId)!.push({
          what: "held",
          property: propertyOf(this.#db, property)!.property.name,
          row: pageTitle(this.#row(row)),
        });
      }
    }
    // What a row gets back may be gone since.
    const setups = new Map<string, DatabaseSetup | null>();
    for (const pageId of left.keys()) this.#settle(pageId, change, setups);
    return new Map([...left].map(([pageId, each]) => [pageId, eachOnce(each)]));
  }

  /** What can need a Property or a value that an Undo would take away. */
  #elsewhere(ours: Ours): Elsewhere {
    return {
      databases: () => everyDatabase(this.#db).filter(({ deleted }) => !deleted),
      textsNaming: (ids) =>
        pagesNaming(this.#db, ids).map((id) => ({ id, text: this.#docOf(this.#row(id)) })),
      going: (moves) => {
        if ("changes" in ours) return new Set();
        const there = this.list().map((page) => {
          const to = moves.get(page.id);
          return to && "at" in to ? { ...page, ...to.at } : page;
        });
        return new Set(ours.going(there));
      },
    };
  }

  /**
   * What came back under another name, as its own was taken, gets its own if that is
   * free by now. Otherwise that is named.
   */
  #nameAgain(
    isBack: readonly CameBack[],
    left: ReadonlyMap<string, LeftAlone[]>,
    change: (pageId: string, edit: Edit) => void,
  ): void {
    for (const { databaseId, edit, name, now } of isBack) {
      // It may have gone on to a third name with what else is taken back.
      if (name === now || this.#nameOf(edit) !== now) continue;
      try {
        const { of, id } = edit;
        const setting = { type: "setup", field: "name", id, to: name } as const;
        change(databaseId, of === "option" ? { ...setting, of, in: edit.in } : { ...setting, of });
      } catch (error) {
        if (!(error instanceof PageError)) throw error;
        const of =
          edit.of === "option" ? { property: this.#nameOf({ of: "property", id: edit.in }) } : {};
        left.get(databaseId)!.push({ what: "renamed", name, now, ...of });
      }
    }
  }

  /** What a View, a Property or one of its options is called now; "" for one that is gone. */
  #nameOf(
    it: { of: "view" | "property"; id: string } | { of: "option"; id: string; in: string },
  ): string {
    if (it.of === "view") return viewNamed(this.#db, it.id);
    const property = propertyOf(this.#db, it.of === "option" ? it.in : it.id)?.property;
    const named = it.of === "option" ? property?.options?.find(({ id }) => id === it.id) : property;
    return named?.name ?? "";
  }

  /**
   * Makes the changes of an Undo, and answers with those that what came since rules
   * out: a name that is taken, a link that doesn't fit, a Page that is inside this one,
   * the text of one that is a Database now.
   */
  #takenOneByOne(edits: readonly Back[], change: Settling): readonly Back[] {
    return stillRefused(edits, ([pageId, edit]) => {
      if (edit.type === "value") {
        const { property, value } = edit;
        if (sameValue(value, valueOf(this.#db, pageId, property))) return;
        refuseLinks(this.#db, property, value);
      }
      change(pageId, edit);
    });
  }

  /** The Pages with anything to take back: from which of their changes on, and which of those it is. */
  #oursByPage(ours: Ours): Map<string, { from: number; isOurs: (change: KeptChange) => boolean }> {
    const found = new Map<string, { from: number; isOurs: (change: KeptChange) => boolean }>();
    if ("changes" in ours) {
      const pages = this.#db.all<{ page_id: string; id: number }>(
        `SELECT page_id, min(id) AS id FROM page_changes
         WHERE id IN (SELECT value FROM json_each(?))
           AND page_id NOT IN (SELECT value FROM json_each(?))
         GROUP BY page_id ORDER BY min(id)`,
        JSON.stringify([...ours.changes]),
        JSON.stringify(ours.gone ?? []),
      );
      const isOurs = ({ id }: KeptChange) => ours.changes.has(id);
      for (const { page_id, id } of pages) found.set(page_id, { from: id, isOurs });
      return found;
    }
    for (const [pageId, turns] of ours.turns) {
      const row = this.#db.get<{ id: number | null }>(
        `SELECT min(id) AS id FROM page_changes
         WHERE page_id = ? AND turn IN (SELECT value FROM json_each(?))`,
        pageId,
        JSON.stringify([...turns]),
      );
      const isOurs = ({ turn }: KeptChange) => turn !== null && turns.has(turn);
      if (row?.id) found.set(pageId, { from: row.id, isOurs });
    }
    return found;
  }

  /**
   * Whether anyone else gave a row that holds something for this Property, or this one
   * of its options, its value. One that only followed from the setup nobody gave.
   */
  #othersFilledIn(propertyId: string, from: number, ours: Ours, optionId = ""): boolean {
    const filledIn = this.#db.all<KeptChange>(
      `SELECT page_changes.id, page_changes.turn FROM property_values
       JOIN page_changes ON page_changes.page_id = property_values.page_id AND page_changes.id >= ?2
       WHERE property_id = ?1 AND instr(property_values.value, ?3) > 0 AND CASE edit ->> 'type'
         WHEN 'value' THEN edit ->> 'property' = ?1 AND edit ->> 'settled' IS NULL
           AND instr(edit ->> 'value', ?3) > 0
         WHEN 'made' THEN edit ->> 'settled' IS NOT ?1 AND instr(edit ->> ('$.content.values."' || ?1 || '"'), ?3) > 0
         ELSE 0 END`,
      propertyId,
      from,
      optionId,
    );
    return !filledIn.every(inAnyOf(ours));
  }

  /** The Pages a Session changed in a turn, but for those it only deleted, in its order. */
  changedInTurn(sessionId: string, turn: string): ChangedInTurn[] {
    return this.#db
      .all<{ page_id: string; at: number; made: number; set_up: number; settled: number }>(
        `SELECT page_id, min(at) AS at, max(edit ->> 'type' = 'made') AS made,
           max(edit ->> 'type' = 'setup') AS set_up,
           min(edit ->> 'type' = 'value' AND edit ->> 'settled' IS NOT NULL) AS settled
         FROM page_changes
         WHERE turn = ? AND author = 'session' AND author_id = ? GROUP BY page_id ORDER BY min(id)`,
        turn,
        sessionId,
      )
      .map(({ page_id: pageId, at, made, set_up: setUp, settled: follows }) => ({
        pageId,
        at,
        made: made === 1,
        setUp: setUp === 1,
        settled: follows === 1,
      }));
  }

  /** The id of a Page's newest change. */
  newestChange(pageId: string): number {
    return this.#history.newestChange(pageId);
  }

  /**
   * Whether anyone gave a row a value for a Property after its change `after`, as far as
   * the changes are kept. One that only followed from the setup nobody gave.
   */
  wasGivenSince(pageId: string, propertyId: string, after: number): boolean {
    const changes = this.#history.valueChanges(propertyId, [pageId]).get(pageId) ?? [];
    return changes.some(({ id, settled: follows }) => id > after && !follows);
  }

  /** Whether anyone but these turns changed what a Page says, after its change `after`. */
  othersWrote(pageId: string, turns: ReadonlySet<string>, after = 0): boolean {
    const isOurs = ({ turn }: KeptChange) => turn !== null && turns.has(turn);
    return othersWrote(this.#history.since(this.#readableRow(pageId), after + 1, isOurs));
  }

  /** Where the next new Page in a place goes. */
  #nextOnTop(place: PagePlace): number {
    return positionOnTop(
      this.#db.all<Pick<Page, "position">>(
        `SELECT position FROM pages WHERE ${isIn(place)} ORDER BY position LIMIT 1`,
        ...idsOf(place),
      ),
    );
  }

  #make(
    tx: WriteTransaction,
    {
      title: given = "",
      titled,
      icon = null,
      wide = false,
      block = false,
      style,
      doc: written = readPage(emptyPage()),
      setup,
      dayProperty,
      values,
      id = randomUUID(),
      copied = {},
      parts = [],
      asGiven = true,
      position,
      locked = false,
      createdAt,
      updatedAt,
      template,
      from: _from,
      addsToTemplate: _addsToTemplate,
      ...where
    }: NewPage,
    by: ChangedBy,
  ): Saved {
    const { text: doc } = evened({ before: null, steps: [], after: written }, (each) =>
      this.#synced(each, id),
    );
    const place = this.#placeOf({ in: where });
    const [holder] = this.#there(place.parentId);
    if (template && !(holder ? holder.database : place.workspaceId === null)) {
      throw noTemplateThere();
    }
    const nearest = template ? id : holder?.template;
    const at = this.#now();
    const page: Page = {
      ...place,
      position: position ?? this.#nextOnTop(place),
      id,
      title: given,
      icon,
      database: setup !== undefined,
      wide,
      ...(locked ? { locked } : {}),
      ...(block ? { block } : {}),
      ...(style ? { style } : {}),
      ...(nearest === undefined ? {} : { template: nearest }),
      linksTo: pagesLinkedIn(doc),
      createdAt: createdAt ?? at,
      updatedAt: updatedAt ?? at,
    };
    if (setup && !isEmpty(doc)) throw noTextInDatabase();
    const held: RowValues = {};
    const around = place.parentId === null ? null : setupOf(this.#db, place.parentId);
    for (const property of around ? propertiesOf(around) : []) {
      const value = this.#along(property, property, copied[property.id] ?? null);
      const taken = isTakenDay(this.#db, page, property.id, value);
      if (value !== null && !taken) held[property.id] = value;
    }
    for (const [property, asked] of Object.entries(values ?? {})) {
      const value = this.#valueFor(page, property, asked, held[property]);
      refuseTakenDay(this.#db, page, property, value);
      if (value === null) delete held[property];
      else held[property] = value;
    }
    if (!asGiven) {
      const named = Object.keys(values ?? {});
      const changed = named.filter((each) => held[each] !== undefined);
      Object.assign(held, this.#follows(page, { held, given: named, changed, isNew: true }));
    }
    const status = around && !template ? statusOf(around) : null;
    const picked = status && held[status.id] !== undefined;
    if (status) held[status.id] ??= settled(status, null)!;
    for (const property of around ? propertiesOf(around) : []) {
      const value = this.#withId(page, property, held[property.id] ?? null);
      if (value !== null) held[property.id] = value;
    }
    const title = given || (titled?.(held) ?? "");
    page.title = title;
    const kept = doc.toJSON() as PageDoc;
    tx.run(
      `INSERT INTO pages (id, project_id, workspace_id, parent_id, position, title, icon, doc, format, version, created_at, updated_at, template, wide, block, style, locked)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
      page.id,
      page.projectId,
      page.workspaceId,
      page.parentId,
      page.position,
      title,
      icon,
      JSON.stringify(kept),
      this.#format,
      page.createdAt,
      page.updatedAt,
      page.template ?? null,
      wide ? 1 : 0,
      block ? 1 : 0,
      style ? JSON.stringify(style) : null,
      locked ? 1 : 0,
    );
    if (setup) putSetup(tx, page.id, setup);
    putParts(tx, page.id, parts);
    if (dayProperty !== undefined && this.#mayKeepDailyNotes(page)) {
      keepDailyNotesIn(tx, { databaseId: page.id, dayProperty });
    }
    for (const [property, value] of Object.entries(held)) putValue(tx, page.id, property, value);
    const made = {
      type: "made",
      content: { title, icon, ...(style ? { style } : {}), doc: kept, ...besides(held, setup) },
      ...(status && !picked ? { settled: status.id } : {}),
    } as const;
    const after = this.#afterSave(tx, null, page, doc, made, by, at);
    page.linksTo = this.#linksOf(page.id);
    const relinked = page.linksTo.length > 0;
    const listedParts = parts.length > 0 ? { parts: fromRow(this.#row(page.id)).parts! } : {};
    return { page: { ...page, ...listedParts }, doc, version: 0, ...after, relinked, along: [] };
  }

  /**
   * Whether a Database made for daily notes is the one that keeps them: while no other
   * does, or that is in the Trash. A Template is none, and a Workspace closes some day.
   */
  #mayKeepDailyNotes({ template, workspaceId }: Page): boolean {
    if (template !== undefined || workspaceId !== null) return false;
    const kept = dailyDatabase(this.#db);
    return kept === undefined || this.find(kept.databaseId) === undefined;
  }

  /** Whether "Today" makes its notes in this Database. */
  keepsDailyNotes(pageId: string): boolean {
    return dailyDatabase(this.#db)?.databaseId === pageId;
  }

  /** A Page's text and title, then every change to it. */
  follow(pageId: string, resumeFrom: string | undefined, signal?: AbortSignal) {
    this.#row(pageId);
    let watched = this.#watched.get(pageId);
    if (!watched) {
      const opened: Watched = {
        stream: new LiveStream({
          snapshot: () => this.#snapshot(pageId),
          // A window away for longer asks for what it missed.
          capacity: 256,
          onSubscribers: (count) => {
            if (count === 0) delete opened.doc;
          },
        }),
      };
      watched = opened;
      this.#watched.set(pageId, watched);
    }
    return watched.stream.follow(resumeFrom, signal);
  }

  /**
   * Adds steps made against `version` to the text, all or none. Not `accepted`
   * when others came first: they have to be made again on top of those. Nor when
   * `version` counts from before a restore.
   */
  write(
    {
      pageId,
      version,
      steps,
      restoredAt = this.#restoredAt,
    }: {
      pageId: string;
      version: number;
      steps: readonly unknown[];
      restoredAt?: number | null | undefined;
    },
    by: ChangedBy,
  ): { accepted: boolean } {
    return this.#change((change) => {
      const { version: newest } = this.#row(pageId);
      if (this.#takenBefore(by)) return { accepted: true };
      if (newest !== version || restoredAt !== this.#restoredAt) return { accepted: false };
      change(pageId, { type: "steps", steps: stepsFrom(steps) }, by);
      return { accepted: true };
    });
  }

  /** Has blocks go from one text to the end of another, or into a new Page inside the first. */
  sendBlocks(
    { pageId, version, restoredAt = this.#restoredAt, steps, blocks, to }: PageSendBlocks,
    by: ChangedBy,
  ): { accepted: boolean; changes: number[] } {
    return this.#change((change, _tx, make, made) => {
      const from = this.#row(pageId);
      this.#refuseInTrash(from);
      if (from.version !== version || restoredAt !== this.#restoredAt) {
        return { accepted: false, changes: [] };
      }
      const doc = asKnown(() => readPage(blocks));
      if ("pageId" in to) {
        if (to.pageId === pageId) throw unknownChange();
        const row = this.#row(to.pageId);
        this.#refuseInTrash(row);
        if (row.locked === 1) throw isLocked(row);
        if (row.database) throw noTextInDatabase();
        const step = stepAtEnd(this.#docOf(row), doc.children);
        change(to.pageId, { type: "steps", steps: [step] }, by);
      } else {
        const { newPage: id, title } = to;
        make({ ...insideOf(fromRow(from)), id, title, doc }, by);
      }
      change(pageId, { type: "steps", steps: stepsFrom(steps) }, by);
      return { accepted: true, changes: idsOfChanges(made) };
    });
  }

  retitle(pageId: string, title: string, by: ChangedBy): { changeId: number } {
    return this.#change((change) => {
      this.#row(pageId);
      const before = this.#takenBefore(by);
      return {
        changeId: before?.change_id ?? change(pageId, { type: "title", title }, by).change.id,
      };
    });
  }

  setIcon(pageId: string, icon: string | null, by: ChangedBy): Page {
    return this.#change((change) => {
      const row = this.#row(pageId);
      return this.#takenBefore(by) ? fromRow(row) : change(pageId, { type: "icon", icon }, by).page;
    });
  }

  setStyle(pageId: string, to: StylePart, by: ChangedBy): Page {
    return this.#change((change) => change(pageId, { type: "style", ...to }, by).page);
  }

  /** How it is shown, which is no change to what it says: nothing is written down of it. */
  setWide(pageId: string, wide: boolean): Page {
    return this.#setBeside(pageId, "wide", wide);
  }

  /** Whether it stays as it is, which only the person says: nothing is written down of it either. */
  setLocked(pageId: string, locked: boolean): Page {
    if (locked && this.#row(pageId).database) {
      throw new PageError("conflict", () => t("refused.pages.noLockedDatabase"));
    }
    return this.#setBeside(pageId, "locked", locked);
  }

  /** What a list says of it beside what the Page itself does. */
  #setBeside(pageId: string, what: "wide" | "locked", to: boolean): Page {
    this.#refuseInTrash(this.#row(pageId));
    this.#db.write((tx) => {
      tx.run(`UPDATE pages SET ${what} = ? WHERE id = ?`, to ? 1 : 0, pageId);
    });
    const page = fromRow(this.#row(pageId));
    this.#db.afterWrite(() => this.#tellLists(page));
    return page;
  }

  /**
   * Ends an open copy: nothing more is taken from it. Answers how many of its
   * changes were.
   */
  endCopy(pageId: string, client: string): { taken: number } {
    this.#row(pageId);
    return this.#db.write((tx) => {
      tx.run(
        `INSERT INTO page_copies (client, page_id, taken, ended) VALUES (?, ?, 0, 1)
         ON CONFLICT (client) DO UPDATE SET ended = 1`,
        client,
        pageId,
      );
      return { taken: this.#copy(client)!.taken };
    });
  }

  #copy(client: string): CopyRow | undefined {
    return this.#db.get<CopyRow>("SELECT * FROM page_copies WHERE client = ?", client);
  }

  /** What was taken from this copy when this change of it is among that; throws once it has ended. */
  #takenBefore({ client, nth }: ChangedBy): CopyRow | undefined {
    const copy = client === null ? undefined : this.#copy(client);
    if (copy?.ended) {
      throw new PageError("conflict", () => t("refused.pages.carriedOn"));
    }
    return copy && nth !== undefined && nth <= copy.taken ? copy : undefined;
  }

  /** Moves a Page, with everything inside it. */
  move(pageId: string, to: PageTarget, by: ChangedBy): MovedPage {
    return this.#change((change, _tx, _make, made) => {
      const left = this.#moveRow(pageId, to, (id, edit) => void change(id, edit, by));
      return { ...fromRow(this.#row(pageId)), left, changes: idsOfChanges(made) };
    });
  }

  /** Moves several to one place, all or none: on top of what is there, in this order. */
  moveSeveral(
    pageIds: readonly string[],
    to: PageTarget,
    by: ChangedBy,
  ): Pick<MovedPage, "left" | "changes"> {
    return this.#change((change, _tx, _make, made) => {
      const left = [...new Set(pageIds)]
        .toReversed()
        .flatMap((id) => this.#moveRow(id, to, (page, edit) => void change(page, edit, by)));
      return { left: [...new Set(left)], changes: idsOfChanges(made) };
    });
  }

  /**
   * Puts Pages into the Trash, all or none, each with everything inside it.
   * Answers with those that are entries there now, without the ones that went
   * along with another; `tell` tells the lists. With `asRows` they are rows of one
   * Database and all one entry, of that id.
   */
  remove(
    pageIds: readonly string[],
    deletion: Deletion,
    { asRows }: { asRows?: string } = {},
  ): { entries: string[]; tell: () => void } {
    for (const id of pageIds) this.#refuseInTrash(this.#row(id));
    const there = this.list();
    const asked = new Set(pageIds);
    const top = there
      .filter((page) => asked.has(page.id))
      .filter((page) => !pagesAbove(there, page).some(({ id }) => asked.has(id)))
      .map(({ id }) => id);
    const holding = new Set(there.map(({ parentId }) => parentId));
    const gone: string[] = [];
    this.#db.write((tx) => {
      if (asRows) putInTrash(tx, { kind: "rows", id: asRows }, deletion);
      for (const each of top) {
        const entry = asRows ?? each;
        if (!asRows) putInTrash(tx, { kind: "page", id: entry }, deletion);
        const inside = holding.has(each) ? pagesUnder(there, each) : [];
        for (const id of [each, ...inside.map((page) => page.id)]) {
          tx.run("UPDATE pages SET trashed_with = ? WHERE id = ?", entry, id);
          gone.push(id);
        }
      }
    });
    const entries = asRows ? [asRows] : top;
    const tell = () => {
      for (const id of gone) this.live.removed(id);
    };
    return { entries, tell };
  }

  /**
   * Lets go of a draft for good, with what its Template put inside it, unless something was
   * written in it or leads to it. Answers whether it went.
   */
  discard(pageId: string, by: PageAuthor): boolean {
    const madeUntil = this.#drafts.get(pageId);
    if (madeUntil === undefined || !this.find(pageId)) return false;
    // One that stays now is a Page like any other.
    this.#drafts.delete(pageId);
    if (this.#isWritten(pageId, madeUntil) || this.#isLedTo(pageId)) return false;
    this.#db.write((tx) => {
      const { tell } = this.remove([pageId], { by, at: this.#now() });
      const forgotten = this.forget(tx, pageId);
      this.#db.afterWrite(() => {
        tell();
        forgotten();
      });
    });
    return true;
  }

  /** Whether it says something else than it did up to this change. What Loom did to it by itself doesn't count. */
  #isWritten(pageId: string, madeUntil: number): boolean {
    const since = this.#db
      .all<ChangeRow & { page_id: string }>(
        `WITH RECURSIVE under (id) AS (
           SELECT ? UNION SELECT pages.id FROM pages JOIN under ON pages.parent_id = under.id
         )
         SELECT * FROM page_changes WHERE page_id IN (SELECT id FROM under) AND id > ?
           AND author != 'loom' AND edit ->> 'settled' IS NULL`,
        pageId,
        madeUntil,
      )
      .map((row) => ({ of: row.page_id, edit: changeFrom(row).edit }));
    if (since.length === 0) return false;
    const [making] = this.#db.all<ChangeRow>(
      "SELECT * FROM page_changes WHERE page_id = ? AND edit ->> 'type' = 'made'",
      pageId,
    );
    const made = making && changeFrom(making).edit;
    if (made?.type !== "made" || !made.content) return true;
    const { title, icon = null, style, doc, values = {} } = made.content;
    const now = this.#readableRow(pageId);
    const isSame = {
      title: now.title === title,
      icon: now.icon === icon,
      style: isDeepStrictEqual(fromRow(now).style, style),
      steps: isDeepStrictEqual(JSON.parse(now.doc), doc),
    };
    return since.some(({ of, edit }) => {
      if (of !== pageId) return true;
      if (edit.type === "value") {
        const { property } = edit;
        return !sameValue(now.values?.[property] ?? null, values[property] ?? null);
      }
      return !(edit.type in isSame && isSame[edit.type as keyof typeof isSame]);
    });
  }

  /** Whether another Page links to it, a chat is about it or a Workspace was started from it. */
  #isLedTo(pageId: string): boolean {
    return (
      this.#db.get(
        `SELECT 1 WHERE EXISTS (SELECT 1 FROM page_links WHERE to_page = ?1 AND from_page != ?1)
           OR EXISTS (SELECT 1 FROM session_mentions WHERE page_id = ?1)
           OR EXISTS (SELECT 1 FROM sources_read WHERE page_id = ?1)
           OR EXISTS (SELECT 1 FROM workspaces WHERE json_extract(source, '$.pageId') = ?1)`,
        pageId,
      ) !== undefined
    );
  }

  /**
   * Takes a Page out of the Trash, with all that went with it, to where it was;
   * directly into its Project when the Page it was in is gone, or is in the
   * Trash itself. Its Project has to be there.
   */
  restoreFromTrash(pageId: string, by: ChangedBy): Page {
    const back = this.#rows("trashed_with = ?", pageId);
    this.#change((change, tx) => {
      tx.run("UPDATE pages SET trashed_with = NULL WHERE trashed_with = ?", pageId);
      takeFromTrash(tx, pageId);
      const { project_id: projectId, parent_id: parentId } = this.#row(pageId);
      // What its Database has may have changed while it was away.
      this.#settle(pageId, (id, edit) => void change(id, edit, by));
      if (parentId === null || this.#there(parentId).length > 0) return;
      change(pageId, { type: "moved", to: { in: directlyIn(projectId) } }, by);
    });
    this.#db.afterWrite(() => {
      for (const { id } of back) this.#tellLists(fromRow(this.#row(id)));
    });
    return fromRow(this.#row(pageId));
  }

  /** The same for rows that went as one entry. Their Database has to be there. */
  restoreRows(entry: string, by: ChangedBy): void {
    const back = this.#rows("trashed_with = ?", entry).map(({ id }) => id);
    this.#change((change, tx) => {
      tx.run("UPDATE pages SET trashed_with = NULL WHERE trashed_with = ?", entry);
      takeFromTrash(tx, entry);
      const setups = new Map<string, DatabaseSetup | null>();
      for (const row of back) this.#settle(row, (id, edit) => void change(id, edit, by), setups);
    });
    this.#db.afterWrite(() => {
      for (const id of back) this.#tellLists(fromRow(this.#row(id)));
    });
  }

  /**
   * Of these single changes those that made a Page: which it is, and whether anyone
   * changed it since by another one.
   */
  madeBy(changes: readonly number[]): { pageId: string; changedSince: boolean }[] {
    return this.#db
      .all<{ page_id: string; since: number }>(
        `WITH ours AS (SELECT value AS id FROM json_each(?))
         SELECT page_id, EXISTS (
           SELECT 1 FROM page_changes AS later
           WHERE later.page_id = page_changes.page_id AND later.id > page_changes.id
             AND later.id NOT IN (SELECT id FROM ours) AND later.edit ->> 'settled' IS NULL
             AND later.edit ->> 'type' != 'moved'
         ) AS since
         FROM page_changes WHERE id IN (SELECT id FROM ours) AND edit ->> 'type' = 'made'`,
        JSON.stringify(changes),
      )
      .map(({ page_id: pageId, since }) => ({ pageId, changedSince: since === 1 }));
  }

  /** The changes that made these Pages. */
  makingOf(pageIds: readonly string[]): number[] {
    return this.#db
      .all<{ id: number }>(
        `SELECT id FROM page_changes
         WHERE page_id IN (SELECT value FROM json_each(?)) AND edit ->> 'type' = 'made'`,
        JSON.stringify(pageIds),
      )
      .map(({ id }) => id);
  }

  /** Tells the lists that a Project's Pages went into the Trash with it. */
  projectRemoved(projectId: string): void {
    for (const { id } of this.removed().get(projectId) ?? []) this.live.removed(id);
  }

  /** Tells the lists that a Project's Pages came out of the Trash with it. */
  projectRestored(projectId: string): void {
    for (const page of this.list()) if (page.projectId === projectId) this.#tellLists(page);
  }

  /**
   * Deletes a Page in the Trash for good, with all that went with it and every
   * change kept of them. One deleted before it, from inside it, stays in the
   * Trash, and its place is directly in the Project now. Call what this returns
   * once the transaction has worked.
   */
  forget(tx: WriteTransaction, pageId: string): () => void {
    const left = this.#rows(
      `trashed_with != ? AND parent_id IN (SELECT id FROM pages WHERE trashed_with = ?)`,
      pageId,
      pageId,
    );
    const moved = left.flatMap(({ id, project_id: projectId }) => {
      // What it held in there goes, but for its Versions.
      this.#history.keepNewest(tx, this.#asKept(this.#row(id)));
      return this.#putInPlace(tx, id, { in: directlyIn(projectId) });
    });
    const databases = this.#databasesIn("trashed_with = ?", pageId);
    tx.run("DELETE FROM pages WHERE trashed_with = ?", pageId);
    takeFromTrash(tx, pageId);
    dropLostProperties(tx);
    databases.push(...dropLostOtherSides(tx));
    // One that was a row holds nothing without its Database.
    for (const { id } of left) keepHeld(tx, id);
    return () => {
      for (const { id } of moved) {
        // It may have been deleted for good in the same step.
        for (const row of this.#rows("id = ?", id)) this.#tellLists(fromRow(row));
      }
      this.#forgot(databases);
    };
  }

  #databasesIn(where: string, id: string): string[] {
    return this.#rows(`${where} AND ${pageIsDatabase}`, id).map((row) => row.id);
  }
  #forgot(databaseIds: readonly string[]): void {
    for (const id of databaseIds) for (const listener of this.#forgottenListeners) listener(id);
  }

  /**
   * Deletes for good every Page of a Project in the Trash, those deleted before it among
   * them. Call what this returns once the transaction has worked.
   */
  forgetProject(tx: WriteTransaction, projectId: string): () => void {
    const databases = this.#databasesIn("project_id = ?", projectId);
    tx.run("UPDATE pages SET trashed_with = NULL WHERE project_id = ?", projectId);
    tx.run(
      "DELETE FROM trash WHERE kind = 'page' AND id IN (SELECT id FROM pages WHERE project_id = ?)",
      projectId,
    );
    // Together, since those inside others refer to them.
    tx.run("DELETE FROM pages WHERE project_id = ?", projectId);
    dropLostRows(tx);
    dropLostProperties(tx);
    databases.push(...dropLostOtherSides(tx));
    return () => this.#forgot(databases);
  }

  /** Lets go of a Property in the Trash for good, with its values. Call what this returns once the transaction has worked. */
  forgetProperty(
    tx: WriteTransaction,
    { id, databaseId }: { id: string; databaseId: string },
  ): () => void {
    const others = forgetProperty(tx, id);
    return () => this.#forgot([...new Set([databaseId, ...others])]);
  }

  /** A Page's Versions, the newest first: that one is the Page as it is now. */
  versions(pageId: string): PageVersion[] {
    const row = this.#row(pageId);
    return row.database
      ? this.#history.versionsOfDatabase(this.#asKept(row), (id) => this.#titleOf(id))
      : this.#history.versions(pageId);
  }

  /** What a Version says, and the one before it. */
  version(pageId: string, versionId: number): OpenedVersion {
    const row = this.#readableRow(pageId);
    const opened = this.#history.open(row, versionId, (id) => this.#titleOf(id));
    const { end, endBefore } = this.#history.endOf(pageId, versionId);
    const properties = this.#propertiesAsOf(row, end, opened.content.values);
    const propertiesBefore =
      endBefore === undefined ? null : this.#propertiesAsOf(row, endBefore, opened.before?.values);
    return {
      ...opened,
      ...(properties ? { properties } : {}),
      ...(propertiesBefore ? { propertiesBefore } : {}),
    };
  }

  /** What a Page is called, also in the Trash. */
  #titleOf(pageId: string): string {
    const page = this.#db.get<{ title: string }>("SELECT title FROM pages WHERE id = ?", pageId);
    return page ? pageTitle(page) : deletedName.page;
  }

  /**
   * The Properties of the Database a Page was a row of, once its change `changeId` was made
   * (null for now), as they were then, with those that `held` names besides; null
   * when it was no row and held nothing.
   */
  #propertiesAsOf(row: PageRow, changeId: number | null, held: RowValues = {}): Property[] | null {
    const home = changeId === null ? row.parent_id : this.#homeAsOf(row, changeId);
    const isDatabase = home !== null && setupOf(this.#db, home) !== null;
    const setup = !isDatabase
      ? null
      : changeId === null
        ? setupOf(this.#db, home)
        : this.#history.setupAsOf(this.#asKept(this.#row(home)), changeId);
    const properties = setup ? propertiesOf(setup) : [];
    // Where the single changes are gone, one may have come after what is known of the setup.
    const others = Object.keys(held).flatMap((id) => {
      if (properties.some((each) => each.id === id)) return [];
      return (
        setup?.properties.find((each) => each.id === id) ?? propertyOf(this.#db, id)?.property ?? []
      );
    });
    const all = [...properties, ...others.map((each) => ({ ...each, deleted: false }))];
    return setup || Object.keys(held).length > 0 ? all : null;
  }

  /** What a Page was directly in, once its change `changeId` was made. */
  #homeAsOf({ id, parent_id: now }: PageRow, changeId: number): string | null {
    const moved = this.#db.get<{ home: string | null }>(
      `SELECT edit ->> '$.before.parentId' AS home FROM page_changes
       WHERE page_id = ? AND id > ? AND edit ->> 'type' = 'moved' ORDER BY id LIMIT 1`,
      id,
      changeId,
    );
    return moved ? moved.home : now;
  }

  /**
   * The single changes a Version is made of, on what the Page said before them;
   * null once they aren't kept any more. Undo starts from here.
   */
  changesOf(pageId: string, versionId: number) {
    return this.#history.changesOf(this.#readableRow(pageId), versionId);
  }

  /** Lets go of what the history no longer keeps. */
  thinOutHistory(): void {
    if (!this.#db.readOnly) this.#history.thinOut(this.#now());
  }

  /**
   * The changes to the text since `version`, or null when they aren't all kept, or
   * when that counts from before a restore.
   */
  changesSince(
    pageId: string,
    version: number,
    restoredAt = this.#restoredAt,
  ): PageChange[] | null {
    const { version: newest } = this.#row(pageId);
    if (restoredAt !== this.#restoredAt) return null;
    const changes = this.#db
      .all<ChangeRow>(
        "SELECT * FROM page_changes WHERE page_id = ? AND version >= ? ORDER BY id",
        pageId,
        version,
      )
      .map(changeFrom);
    let reached = version;
    for (const { edit } of changes) {
      if (edit.type !== "steps" || edit.version !== reached) return null;
      reached += edit.steps.length;
    }
    return reached === newest ? changes : null;
  }

  /**
   * Runs `work` in one transaction: all the changes it makes, to one Page or to
   * several, or none. Whoever watches hears of them afterwards.
   */
  #change<T>(
    work: (
      change: Changing,
      tx: WriteTransaction,
      make: Making,
      /** What was changed so far. */
      made: readonly Saved[],
    ) => T,
  ): T {
    const made: Saved[] = [];
    const keep = (saved: Saved) => {
      made.push(saved);
      return saved;
    };
    const result = this.#db.write((tx) => {
      const save: Changing = (pageId, edit, by) => keep(this.#save(tx, pageId, edit, by));
      return work(
        (pageId, edit, by, passOver) => {
          // The person's own words are taken all the same: one of their windows may send them late.
          if (by.by.kind === "session" && staysLocked(edit)) {
            const row = this.#row(pageId);
            if (row.locked === 1) throw isLocked(row);
          }
          const saved = save(pageId, edit, by);
          // A row that follows wasn't restored itself.
          const { reason, ...along } = by;
          const following = reason?.type === "restored" ? along : by;
          const settle: Settling = (row, value) => void save(row, value, following);
          this.#settleAfter(pageId, saved.change, settle, passOver);
          if (edit.type === "steps") this.#evenOut(saved, edit.steps, by, save);
          return saved;
        },
        tx,
        (page, by) => keep(this.#make(tx, page, by)),
        made,
      );
    });
    this.#db.afterWrite(() => {
      for (const saved of made) this.#tellWatching(saved);
      // The lists hear of each Page once, as it is after all of it.
      for (const saved of Map.groupBy(made, ({ page }) => page.id).values()) this.#tellOf(saved);
      const changed = made.map(({ page, docBefore, change: { edit, by } }) => ({
        page,
        edit,
        by,
        textBefore: docBefore,
      }));
      if (changed.length === 0) return;
      for (const listener of this.#changeListeners) {
        try {
          listener(changed);
        } catch (error) {
          // The changes are kept, whatever goes wrong for one that hears of them.
          console.error("[pages] telling of a change:", error);
        }
      }
    });
    return result;
  }

  #tellWatching({ page, doc, version, change }: Saved): void {
    const watched = this.#watched.get(page.id);
    if (!watched) return;
    if (doc && watched.stream.subscriberCount > 0) watched.doc = { version, node: doc };
    watched.stream.publish(change);
  }

  /** Tells the lists of what was done to one Page. */
  #tellOf(saved: readonly Saved[]): void {
    const { page } = saved.at(-1)!;
    const told = this.#toldAt.get(page.id) ?? 0;
    const showsMore = saved.some(
      ({ change: { edit }, startsVersion, relinked }) =>
        startsVersion || relinked || showsInLists(edit),
    );
    if (showsMore || page.updatedAt - told >= listEveryMs) this.#tellLists(page);
    for (const { along } of saved) for (const each of along) this.#tellLists(each);
  }

  #save(tx: WriteTransaction, pageId: string, edit: Edit, by: ChangedBy): Saved {
    const row = this.#asKept(this.#row(pageId));
    if (edit.type === "value" && edit.settled) {
      const isElsewhere = propertyOf(tx, edit.property)?.databaseId !== row.parent_id;
      if (isElsewhere || this.#isInTrash(pageId)) return this.#saveAway(tx, row, edit, by);
    }
    // A window that had it open may still send what was typed or picked there.
    const stillTaken =
      edit.type === "steps" ||
      edit.type === "title" ||
      (edit.type === "icon" && by.client !== null);
    // So that a synced block says the same in there too, should it come out again.
    const isSynced = edit.type === "steps" && edit.synced;
    if (!isSynced && (by.by.kind !== "person" || !stillTaken)) this.#refuseInTrash(row);
    if (edit.type === "moved") return this.#saveMove(tx, row, edit.to, by);
    if (row.format !== this.#format) throw fromNewerLoom();
    let page: Page = { ...fromRow(row), updatedAt: this.#now() };
    let doc: Node | undefined;
    let docBefore: Node | undefined;
    let { version } = row;
    let kept: PageEdit;
    switch (edit.type) {
      case "steps":
        if (row.database) throw noTextInDatabase();
        kept = {
          type: "steps",
          version,
          steps: edit.steps.map((step) => step.toJSON() as { stepType: string }),
        };
        docBefore = this.#docOf(row);
        doc = withSteps(docBefore, edit.steps);
        version += edit.steps.length;
        tx.run(
          "UPDATE pages SET doc = ?, version = ? WHERE id = ?",
          JSON.stringify(doc.toJSON()),
          version,
          pageId,
        );
        break;
      case "title":
        kept = { type: "title", title: edit.title, before: page.title };
        page.title = edit.title;
        break;
      case "icon":
        kept = { type: "icon", icon: edit.icon, before: page.icon };
        page.icon = edit.icon;
        break;
      case "style": {
        const { part, to } = edit;
        kept = { type: "style", part, to, before: page.style?.[part] ?? null } as StyleEdit;
        const { style: _before, ...others } = page;
        const style = withStylePart(page.style, edit);
        page = { ...others, ...(style ? { style } : {}) };
        break;
      }
      case "value": {
        const { property, value } = edit;
        refuseTakenDay(tx, page, property, value);
        kept = { ...edit, before: valueOf(tx, pageId, property) };
        putValue(tx, pageId, property, value);
        break;
      }
      case "setup":
        if (makesDatabase(edit) && row.locked === 1) throw isLocked(row);
        if (makesDatabase(edit) && !isEmpty(this.#docOf(row))) throw noTextInDatabase();
        // Its rows hold something else with it, and their Versions are from before that.
        if (comesOrGoes(edit)) {
          for (const id of pagesWithValue(tx, edit.id)) {
            this.#history.keepNewest(tx, this.#asKept(this.#row(id)));
          }
        }
        kept = changeSetup(tx, pageId, edit, { by: by.by, at: page.updatedAt, turn: by.turn });
        if (makesDatabase(edit)) page.database = edit.to !== null;
        break;
    }
    tx.run(
      "UPDATE pages SET title = ?, icon = ?, style = ?, updated_at = ? WHERE id = ?",
      page.title,
      page.icon,
      page.style ? JSON.stringify(page.style) : null,
      page.updatedAt,
      pageId,
    );
    const after = this.#afterSave(tx, row, page, doc, kept, by, page.updatedAt);
    const linkedBefore = page.linksTo.join();
    page.linksTo = this.#linksOf(pageId);
    const partsBefore = row.parts;
    const parts = this.#db.get<{ parts: string | null }>(
      `SELECT ${partsOfPage} AS parts FROM pages WHERE id = ?`,
      pageId,
    )!.parts;
    page = { ...page, ...partsFrom(parts) };
    const relinked = page.linksTo.join() !== linkedBefore || parts !== partsBefore;
    // Rows link to other Pages once a Property for them comes or goes.
    const along = comesOrGoes(kept)
      ? pagesWithValue(tx, kept.id).map((id) => fromRow(this.#row(id)))
      : [];
    const texts = doc && docBefore ? { doc, docBefore } : {};
    return {
      page,
      ...texts,
      version,
      ...after,
      relinked,
      along,
      ...(isSynced ? { away: true } : {}),
    };
  }

  /**
   * What follows from a Database's setup for a row that is in the Trash or elsewhere. An
   * Undo finds it by the Property, not by the act it followed from, which is about the rows
   * that are there. The Page is as it was: nothing shows that value before the row is back.
   */
  #saveAway(
    tx: WriteTransaction,
    row: KeptRow,
    edit: Extract<Edit, { type: "value" }>,
    { by, client }: ChangedBy,
  ): Saved {
    this.#history.keepNewest(tx, row);
    const kept = { ...edit, before: valueOf(tx, row.id, edit.property) };
    putValue(tx, row.id, edit.property, edit.value);
    const page = fromRow(row);
    const change = { at: this.#now(), by, client, edit: kept };
    for (const step of saveSteps) {
      step(tx, { page, doc: undefined, format: row.format, change, turn: undefined });
    }
    const id = this.#history.newestChange(row.id);
    return {
      page: { ...page, linksTo: this.#linksOf(row.id) },
      version: row.version,
      change: { id, ...change },
      startsVersion: false,
      relinked: false,
      along: [],
      away: true,
    };
  }

  /** A Page's new place, and that of all in it. What it says stays, so its `updatedAt` does. */
  #saveMove(tx: WriteTransaction, row: KeptRow, to: MoveTarget, by: ChangedBy): Saved {
    const { parentId } = this.#placeOf(to);
    // What it holds there is seen only there.
    if (parentId !== row.parent_id) this.#history.keepNewest(tx, row);
    const [page, ...along] = this.#putInPlace(tx, row.id, to) as [Page, ...Page[]];
    // Elsewhere it holds other values: its Version is from before that.
    if (page.parentId !== row.parent_id) this.#history.keepNewest(tx, row);
    const kept: PageEdit = { type: "moved", to: spotOf(page), before: spotOf(fromRow(row)) };
    const after = this.#afterSave(tx, row, page, undefined, kept, by, this.#now());
    page.linksTo = this.#linksOf(page.id);
    return { page, version: row.version, ...after, relinked: false, along };
  }

  /**
   * Keeps what a move changes, the Page itself first. One deleted from inside
   * it goes along.
   */
  #putInPlace(tx: WriteTransaction, pageId: string, to: MoveTarget): Page[] {
    const moved = movePage(this.#around(pageId, to), pageId, to);
    if (moved === "not-found")
      throw new PageError("not-found", () => t("refused.pages.noPage", { id: pageId }));
    if (moved === "inside-itself") {
      throw new PageError("conflict", () => t("refused.pages.intoItself"));
    }
    if (moved === "template") throw noTemplateThere();
    for (const { id, projectId, workspaceId, parentId, position, template = null } of moved) {
      tx.run(
        `UPDATE pages SET template = ?, project_id = ?, workspace_id = ?, parent_id = ?, position = ?
         WHERE id = ?`,
        template,
        projectId,
        workspaceId,
        parentId,
        position,
        id,
      );
    }
    return moved;
  }

  /**
   * All that a move looks at: the Page with what is inside it, the one it goes
   * into or beside, the one it is in then, and those it will stand among. Those in the Trash too: they
   * keep their place among the others.
   */
  #around(pageId: string, to: MoveTarget): Page[] {
    const named = pageNamed(to);
    const place = placeOfTarget(this.#rows("id = ?", named).map(fromRow), to);
    // On top only the first one there says where that is.
    const first = "in" in to ? "ORDER BY position LIMIT 1" : "";
    return this.#rows(
      `id IN (
         WITH RECURSIVE under (id) AS (
           SELECT ? UNION SELECT pages.id FROM pages JOIN under ON pages.parent_id = under.id
         )
         SELECT id FROM under UNION SELECT ? UNION SELECT ?
         ${place ? `UNION SELECT * FROM (SELECT id FROM pages WHERE id != ? AND ${isIn(place)} ${first})` : ""}
       )`,
      pageId,
      named,
      place?.parentId ?? null,
      ...(place ? [pageId, ...idsOf(place)] : []),
    ).map(fromRow);
  }

  /**
   * What follows from every save, in its transaction; `before` is the Page as it
   * was, or null for a new one. Answers with the change as it is kept.
   */
  #afterSave(
    tx: WriteTransaction,
    before: KeptRow | null,
    page: Page,
    doc: Node | undefined,
    edit: PageEdit,
    { by, client, nth, turn, reason }: ChangedBy,
    at: number,
  ): Pick<Saved, "change" | "startsVersion"> {
    const change = { at, by, client, edit };
    for (const step of saveSteps) step(tx, { page, doc, format: this.#format, change, turn });
    // A Version is what a Page says, and a move changes nothing of that.
    const startsVersion =
      edit.type !== "moved" &&
      this.#history.took(tx, page.id, before, {
        by,
        at,
        edit,
        ...(turn === undefined ? {} : { turn }),
        ...(reason === undefined ? {} : { reason }),
      });
    const id = this.#history.newestChange(page.id);
    if (client !== null && nth !== undefined) {
      tx.run(
        `INSERT INTO page_copies (client, page_id, taken, change_id) VALUES (?, ?, ?, ?)
         ON CONFLICT (client) DO UPDATE SET taken = excluded.taken, change_id = excluded.change_id`,
        client,
        page.id,
        nth,
        id,
      );
    }
    return { change: { id, ...change }, startsVersion };
  }

  /** The Pages a Page links to now, in its text and as a row. */
  /**
   * After a change to a text: what was written in a synced block of it goes into every other
   * place that has the same one, also in the Trash, and one that came in says what it says
   * there by now.
   */
  #evenOut(
    { page, doc: after, docBefore }: Saved,
    steps: readonly Step[],
    { by, turn, reason }: ChangedBy,
    save: Changing,
  ): void {
    if (!after || !docBefore) return;
    const { text, written } = evened({ before: docBefore, steps, after }, (id) =>
      this.#synced(id, page.id),
    );
    if (!text.eq(after)) {
      const own = { by, client: null, turn, reason };
      save(page.id, { type: "steps", steps: stepsBetween(after, text) }, own);
    }
    if (written.size === 0) return;
    const others = this.#db.all<{ id: string }>(
      `SELECT DISTINCT page_id AS id FROM page_synced
       WHERE id IN (SELECT value FROM json_each(?)) AND page_id != ?`,
      JSON.stringify([...written.keys()]),
      page.id,
    );
    for (const { id } of others) {
      const says = this.#docOf(this.#row(id));
      const now = stepsBetween(says, withSynced(says, written));
      if (now.length === 0) continue;
      save(id, { type: "steps", steps: now, synced: true }, { by, client: null });
    }
  }

  /** What a synced block says in any other Page than this one; null where none has it. */
  #synced(id: string, pageId: string): Fragment | null {
    const other = this.#db.get<{ id: string }>(
      "SELECT page_id AS id FROM page_synced WHERE id = ? AND page_id != ? LIMIT 1",
      id,
      pageId,
    );
    return (other && syncedIn(this.#docOf(this.#row(other.id))).get(id)?.[0]) ?? null;
  }

  /** The text of an earlier time, with its synced blocks as they are now wherever others have them. */
  asSyncedNow(pageId: string, text: Node): Node {
    const says = [...syncedIn(text).keys()].flatMap((id) => {
      const now = this.#synced(id, pageId);
      return now ? [[id, now] as const] : [];
    });
    return withSynced(text, new Map(says));
  }

  /** The Pages that a synced block stands in, but for those in the Trash. */
  withSyncedBlock(id: string): string[] {
    return this.#rows(
      `NOT ${pageInTrash} AND id IN (SELECT page_id FROM page_synced WHERE id = ?)`,
      id,
    ).map((row) => row.id);
  }

  #linksOf(pageId: string): string[] {
    return JSON.parse(
      this.#db.get<{ links_to: string }>(`SELECT ${linkedIds} FROM pages WHERE id = ?`, pageId)!
        .links_to,
    ) as string[];
  }

  #tellLists(page: Page): void {
    this.#toldAt.set(page.id, page.updatedAt);
    if (!this.#isInTrash(page.id)) return this.live.upserted(page);
    for (const listener of this.#trashListeners) listener(page);
  }

  #isInTrash(pageId: string): boolean {
    return !!this.#db.get(`SELECT 1 FROM pages WHERE id = ? AND ${pageInTrash}`, pageId);
  }

  #refuseInTrash({ id }: Pick<PageRow, "id">): void {
    if (!this.#isInTrash(id)) return;
    throw new PageError("conflict", () => t("refused.pages.inTrash"));
  }

  #row(pageId: string): PageRow {
    const row = this.#db.get<PageRow>(
      `SELECT *, ${linkedIds}, ${partsOfPage} AS parts, ${pageIsDatabase} AS database
       FROM pages WHERE id = ?`,
      pageId,
    );
    if (!row) throw new PageError("not-found", () => t("refused.pages.noPage", { id: pageId }));
    return row;
  }

  /** The same, once it is sure that this build can read it. */
  #readableRow(pageId: string): KeptRow {
    const row = this.#row(pageId);
    if (row.format !== this.#format) throw fromNewerLoom();
    return this.#asKept(row);
  }

  /** With all that a Version of it keeps besides. */
  #asKept(row: PageRow): KeptRow {
    const setup = row.database ? (setupOf(this.#db, row.id) ?? undefined) : undefined;
    return { ...row, ...besides(valuesOf(this.#db, row.id), setup) };
  }

  #docOf({ id, version, format, doc }: PageRow): Node {
    const read = this.#watched.get(id)?.doc;
    if (read?.version === version) return read.node;
    if (format !== this.#format) throw fromNewerLoom();
    try {
      return readPage(JSON.parse(doc));
    } catch {
      throw fromNewerLoom();
    }
  }

  /** As it is kept, unread, so a window that knows more than this build can still show it. */
  #snapshot(pageId: string): PageSnapshot {
    const { title, format, doc, version } = this.#row(pageId);
    return {
      changeId: this.#history.newestChange(pageId),
      title,
      format,
      doc: JSON.parse(doc) as PageDoc,
      version,
      restoredAt: this.#restoredAt,
    };
  }

  /** A Page by its id; none when it isn't there, or in the Trash. */
  #there(pageId: string | null): Page[] {
    return this.#rows(`id = ? AND NOT ${pageInTrash}`, pageId).map(fromRow);
  }

  /** The place a Page would go to, which has to be there and to take Pages. */
  #placeOf(to: MoveTarget): PagePlace {
    const place = placeOfTarget(this.#there(pageNamed(to)), to);
    if (!place) throw new PageError("not-found", () => t("refused.pages.noPlace"));
    const { projectId, workspaceId } = place;
    if (!this.#hasProject(projectId)) {
      throw new PageError("not-found", () => t("refused.pages.noProject", { id: projectId }));
    }
    if (workspaceId === null) return place;
    const workspace = this.#workspace(workspaceId);
    if (!workspace || workspace.projectId !== projectId) {
      throw new PageError("not-found", () => t("refused.pages.noWorkspace", { id: workspaceId }));
    }
    if (workspaceStateFacts[workspace.state].ended) {
      throw new PageError("conflict", () => t("refused.pages.workspaceClosed"));
    }
    return place;
  }

  /**
   * Brings Pages kept in an older format up to this build's, before anything
   * reads one. No steps lead from the old document to the new one, so the
   * version moves on by one that is none: a copy opened before is taken anew.
   * The single changes are carried along, for Undo.
   */
  #migrate(migrations: readonly PageMigration[]): void {
    const older = this.#db.all<PageRow>("SELECT * FROM pages WHERE format < ?", this.#format);
    if (older.length === 0) return;
    this.#db.write((tx) => {
      for (const row of older) {
        const doc = migratePage(JSON.parse(row.doc) as PageDoc, row.format, migrations);
        const version = row.version + 1;
        this.#history.carryAlong(tx, row, doc, version);
        tx.run(
          "UPDATE pages SET doc = ?, format = ?, version = ? WHERE id = ?",
          JSON.stringify(doc),
          this.#format,
          version,
          row.id,
        );
      }
    });
  }
}

/** But for those of rows that are away: they are no part of the act. */
const idsOfChanges = (made: readonly Saved[]) =>
  made.flatMap(({ change, away }) => (away ? [] : [change.id]));

/** What a Version keeps of a Page beside its title, icon and text, as far as there is any. */
const besides = (values: RowValues, setup: DatabaseSetup | undefined) => ({
  ...(Object.keys(values).length > 0 ? { values } : {}),
  ...(setup ? { setup } : {}),
});

/** Whether it brings a Property, or takes it away, and with it what the rows hold for it. */
export const comesOrGoes = (edit: Edit | PageEdit): edit is SetupEdit & { of: "property" } =>
  edit.type === "setup" &&
  edit.of === "property" &&
  (edit.field === "there" || edit.field === "deleted");

/** Whether it makes a Page a Database, or a plain one again. */
const makesDatabase = (
  edit: Edit | PageEdit,
): edit is SetupEdit & { of: "database"; field: "there" } =>
  edit.type === "setup" && edit.of === "database" && edit.field === "there";

/** Whether the lists of Pages show something else after it. */
const showsInLists = (edit: PageEdit): boolean =>
  makesDatabase(edit) || !["setup", "steps", "value"].includes(edit.type);

/** A Task always has a status, but a Template only where it was given one. */
const settledIn = (
  page: Pick<Page, "id" | "template">,
  property: Property,
  value: StoredValue | null,
): StoredValue | null => (value === null && isTemplate(page) ? null : settled(property, value));
const refittedIn = (
  page: Pick<Page, "id" | "template">,
  property: Property,
  value: StoredValue | null,
  today: Day,
): StoredValue | null =>
  value === null && isTemplate(page) ? null : refitted(property, value, today);

type ComesOrGoes = Extract<
  SetupChange,
  { field: "there"; of: "property" | "option" | "view" } | { field: "deleted" }
>;
type ComesBack = ComesOrGoes & { to: { name: string } | false };
/** Something that an Undo brought back into a Database, its own name, and what it is called there. */
interface CameBack {
  databaseId: string;
  edit: ComesBack;
  name: string;
  now: string;
}
const comesBack = (edit: Edit): edit is ComesBack =>
  edit.type === "setup" &&
  ((edit.field === "there" && edit.of !== "database" && edit.to !== null) ||
    (edit.field === "deleted" && !edit.to));

/** Whether a change is one of those to take back, in whichever Page. */
function inAnyOf(ours: Ours): (change: KeptChange) => boolean {
  if ("changes" in ours) return ({ id }) => ours.changes.has(id);
  const turns = new Set([...ours.turns.values()].flatMap((all) => [...all]));
  return ({ turn }) => turn !== null && turns.has(turn);
}

const has = (value: StoredValue | null, optionId: string) => [value].flat().includes(optionId);

const settling = ({ id }: Property, value: StoredValue | null): Edit => ({
  type: "value",
  property: id,
  value,
  settled: true,
});

/**
 * The Property whose old type an edit goes with: a value from before the new one, or the
 * copy that has all of them, which goes once they are back.
 */
function typeBehind(edit: Edit): string | undefined {
  if (edit.type === "value") return edit.property;
  if (edit.type !== "setup" || edit.of !== "property" || edit.field !== "there") return undefined;
  return edit.to === null ? edit.copies : undefined;
}

/** What makes a thing comes before what needs it, and what takes one away after. */
function turnOf(edit: Edit): number {
  // What the rows held before another type goes by the type they had.
  if (edit.type === "setup" && edit.field === "type") return outside.length;
  if (edit.type !== "setup" || edit.field !== "there") return outside.length + 1;
  const turn = outside.indexOf(edit.of);
  return edit.to === null ? 2 * outside.length + 1 - turn : turn;
}
/** What is in what, from the outside. */
const outside: readonly SetupChange["of"][] = ["database", "property", "option", "view"];

/** Whether a row of `pages` is directly in a place, whose ids (`idsOf`) go with the query. */
const isIn = ({ parentId }: PagePlace): string =>
  parentId === null
    ? "parent_id IS NULL AND project_id = ? AND workspace_id IS ?"
    : "parent_id = ?";
const idsOf = ({ projectId, workspaceId, parentId }: PagePlace): (string | null)[] =>
  parentId === null ? [projectId, workspaceId] : [parentId];

/** The Page a target names, if it does. */
const pageNamed = (to: MoveTarget): string | null =>
  "beside" in to ? to.beside : ("at" in to ? to.at : to.in).parentId;

/** Whether a text says nothing: it has no more than empty lines. */
const isEmpty = (doc: Node): boolean =>
  doc.children.every((block) => block.type.name === "paragraph" && block.childCount === 0);

const spotOf = ({ projectId, workspaceId, parentId, position }: Page) => ({
  projectId,
  workspaceId,
  parentId,
  position,
});

const noTemplateThere = () => new PageError("conflict", () => t("refused.pages.templateStays"));

const unknownChange = () => new PageError("invalid", () => t("refused.pages.unknownChange"));

/** What a window sent, read; refused when this Loom knows no such thing. */
function asKnown<Read>(read: () => Read): Read {
  try {
    return read();
  } catch {
    throw unknownChange();
  }
}
const stepsFrom = (steps: readonly unknown[]): Step[] =>
  asKnown(() => steps.map((step) => Step.fromJSON(pageSchema, step)));

/** Whether a lock keeps this from being changed: not a row's values, nor where the Page is. */
const staysLocked = ({ type }: Edit): boolean => type !== "value" && type !== "moved";
const isLocked = (row: Pick<PageRow, "title">) =>
  new PageError("conflict", () => t("refused.pages.locked", { title: pageTitle(row) }));
const noTextInDatabase = () => new PageError("conflict", () => t("refused.pages.noTextInDatabase"));

const fromNewerLoom = () => new PageError("conflict", () => t("refused.pages.newerLoom"));

/** The document after the steps, which all have to fit. */
function withSteps(doc: Node, steps: readonly Step[]): Node {
  try {
    let after = doc;
    for (const step of steps) {
      const result = step.apply(after);
      if (!result.doc) throw new Error(result.failed ?? "The step failed");
      after = result.doc;
    }
    after.check();
    return after;
  } catch {
    throw new PageError("invalid", () => t("refused.pages.noFit"));
  }
}
