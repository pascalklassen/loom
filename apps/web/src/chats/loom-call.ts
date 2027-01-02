// A call of one of Loom's own tools, before it is carried out: the question whether it may,
// which Pages it is about, and all that it asks for. The card that asks the person and the
// call's line in the chat both go by this.

import {
  attachmentNameFrom,
  imageTypeOf,
  loomToolAsked,
  loomToolInputs,
  pageIdFrom,
  pageTitle,
  type LoomToolInput,
  type LoomToolName,
  type photoColours,
} from "@loom/contract";
import { dayInWords, testInWords, titleForCsv } from "@loom/databases";
import { inPercent, listed, t } from "@loom/language";
import { askedLook } from "../pages/look-words.tsx";
import { capitalized } from "../words.ts";
import { saidOf, unsaid, type AskedLine, type CallSubject, type Says } from "./asked-line.ts";
import {
  givenInWords,
  groupsInWords,
  lookOf,
  newInWords,
  newSaid,
  setupSaid,
  sortsInWords,
  startsFrom,
  titleIn,
  totalInWords,
  type Around,
} from "./setup-asked.ts";

type Input = Record<string, unknown>;

/** The question over the card. */
export function askingAbout(tool: LoomToolName, input: Input): string {
  if (tool === "find") {
    const list = loomToolAsked("find", input)?.list;
    return list ? t(`chats.asks.findIn.${list}`) : t("chats.asks.find");
  }
  if (tool === "find_photos") return t("chats.asks.findPhotos");
  if (tool === "read") {
    const { attachment, guide } = input;
    if (guide !== undefined) return t("chats.asks.readGuide");
    if (typeof attachment !== "string") return t("chats.asks.readPage");
    const isPicture = imageTypeOf(attachmentNameFrom(attachment) ?? "") !== null;
    return t(isPicture ? "chats.asks.lookAt" : "chats.asks.readFile");
  }
  if (tool === "change_database") return t("chats.asks.setUp");
  if (tool === "try_out") {
    return t(input["steps"] ? "chats.asks.tryCopy" : "chats.asks.tryDatabase");
  }
  if (tool === "take_over") return t("chats.asks.takeOver");
  if (tool === "restore" && input["pages"] === undefined) return t("chats.asks.undoLast");
  if (tool === "import_csv") {
    return t(Array.isArray(input["columns"]) ? "chats.asks.importFile" : "chats.asks.readFile");
  }
  const [pages] = Object.values(input);
  return t(`chats.asks.${tool}`, {
    count: Array.isArray(pages) && pages.length > 1 ? pages.length : 1,
  });
}

// -- what it is about

/** The Pages a call that changes some names. An agent may send anything, so what doesn't fit is left out. */
const askedToChange: {
  [Name in LoomToolName]?: (input: unknown) => CallSubject["pages"] | undefined;
} = {
  create: (input) =>
    loomToolAsked("create", input)?.pages.map(({ title }) => ({
      id: null,
      title: pageTitle({ title }),
    })),
  edit: (input) => loomToolAsked("edit", input)?.edits.map(byAddress),
  move: (input) => loomToolAsked("move", input)?.moves.map(byAddress),
  delete: (input) => loomToolAsked("delete", input)?.pages.map((page) => byAddress({ page })),
  restore: (input) => loomToolAsked("restore", input)?.pages?.map(byAddress),
  change_database: (input) => {
    const data = loomToolAsked("change_database", input);
    return data && [byAddress({ page: data.database })];
  },
  import_csv: (input) => {
    const data = loomToolAsked("import_csv", input);
    if (!data) return undefined;
    if (data.database !== undefined) return [byAddress({ page: data.database })];
    return data.columns
      ? [
          {
            id: null,
            title: pageTitle({ title: data.title ?? titleForCsv(fileNameOf(data.file)) }),
          },
        ]
      : [];
  },
};
const byAddress = ({ page }: { page: string }) => ({ id: pageIdFrom(page) });

/** A file goes by an address, or by a path as either system writes one. */
const fileNameOf = (file: string): string =>
  attachmentNameFrom(file) ?? file.split(/[\\/]/).findLast(Boolean) ?? t("chats.call.aFile");

export function subjectOf(tool: LoomToolName, input: Input): CallSubject {
  if (tool === "read") {
    const data = loomToolAsked("read", input);
    const { page, attachment, guide, part = 1 } = data ?? {};
    if (guide) return { words: null, pages: [], file: t(`chats.call.guides.${guide}`), part };
    const file =
      attachment === undefined
        ? undefined
        : (attachmentNameFrom(attachment) ?? t("chats.call.aFile"));
    // One of a message is in no Page.
    const pages = page === undefined && file !== undefined ? [] : [{ id: pageIdFrom(page ?? "") }];
    return { words: null, pages, file, part };
  }
  if (tool === "find") {
    const data = loomToolAsked("find", input);
    if (data?.list) {
      const looked = data.words?.trim();
      const file = looked
        ? t(`chats.call.listedFor.${data.list}`, { words: looked })
        : t(`chats.call.listed.${data.list}`);
      return { words: null, pages: [], file, part: 1 };
    }
    const inside = pageIdFrom(data?.in ?? "");
    return {
      words: data?.words?.trim() || null,
      pages: inside === null ? [] : [{ id: inside }],
      part: 1,
    };
  }
  if (tool === "find_photos") {
    return { words: loomToolAsked("find_photos", input)?.words ?? null, pages: [], part: 1 };
  }
  if (tool === "try_out") {
    const { steps, database, goOn } = loomToolAsked("try_out", input) ?? {};
    const count = steps?.length ?? (goOn ? 0 : undefined);
    // A Page of the copy is none that could be opened.
    const pages = count === undefined ? [{ id: pageIdFrom(database ?? "") }] : [];
    return { words: null, pages, steps: count, part: 1 };
  }
  if (tool === "take_over") {
    const steps = loomToolAsked("take_over", input)?.steps.length;
    return { words: null, pages: [], steps: steps ?? 0, part: 1 };
  }
  if (tool === "restore" && input["lastTurn"] !== undefined && input["pages"] === undefined) {
    return { words: null, pages: [], file: t("chats.call.lastChanges"), part: 1 };
  }
  const pages = askedToChange[tool]?.(input) ?? [{ id: null }];
  if (tool === "import_csv") {
    const data = loomToolAsked("import_csv", input);
    const file = data ? fileNameOf(data.file) : t("chats.call.aFile");
    return { words: null, pages, file, looks: data?.columns === undefined, part: 1 };
  }
  return { words: null, pages, part: 1 };
}

// -- all that it asks for

/**
 * All that a call asks for, the lines for each thing it is about: nobody should allow what
 * they can't see. What this Loom has no words for, as in a call of a newer one, or in one
 * that will be refused, stands as it was given.
 */
export function askedOf(tool: LoomToolName, input: Input, around: Around): AskedLine[][] {
  const subject = headOf(tool, input, around);
  const things = thingsOf(tool, input, around);
  if (!things) {
    return [[...subject, ...Object.entries(input).map(([field, value]) => unsaid(field, value))]];
  }
  const [first = [], ...others] = things;
  const all = standsForItself.has(tool) ? things : [[...subject, ...first], ...others];
  return [...all, notKnown(tool, input)].filter((lines) => lines.length > 0);
}
/** What a call is about, over what it asks for. Looking in one Page for any word is about that Page. */
function headOf(tool: LoomToolName, input: Input, around: Around): AskedLine[] {
  const asked = tool === "find" ? loomToolAsked("find", input) : undefined;
  if (asked && !asked.words?.trim()) {
    return asked.in === undefined || pageIdFrom(asked.in) === null
      ? []
      : [titled(asked.in, around)];
  }
  return [{ is: "subject", tool, subject: subjectOf(tool, input) }];
}
/** The others have a subject over their lines. */
const standsForItself: ReadonlySet<LoomToolName> = new Set([
  "create",
  "edit",
  "move",
  "delete",
  "restore",
  "change_database",
]);

/** What `loomToolAsked` leaves out of a call. */
const notKnown = (tool: LoomToolName, input: Input): AskedLine[] =>
  (loomToolInputs[tool].safeParse(input).error?.issues ?? []).flatMap((issue) => {
    if (issue.code !== "unrecognized_keys") return [];
    const holder = issue.path.reduce<unknown>(
      (at, key) => (at as Record<PropertyKey, unknown>)[key],
      input,
    );
    return issue.keys.map((key) => unsaid([...issue.path, key].join("."), (holder as Input)[key]));
  });

/** Null for a call that doesn't fit. */
function thingsOf(tool: LoomToolName, input: Input, around: Around): AskedLine[][] | null {
  const read = <Name extends LoomToolName>(name: Name) => loomToolAsked(name, input);
  const one = <Name extends LoomToolName>(name: Name, says: Says<LoomToolInput<Name>>) => {
    const asked = read(name);
    return asked ? [saidOf<LoomToolInput<Name>>(asked, says)] : null;
  };
  switch (tool) {
    case "create":
      return read("create")?.pages.map((each) => madeSaid(around, each)) ?? null;
    case "edit":
      return read("edit")?.edits.map((each) => editSaid(around, each)) ?? null;
    case "move":
      return (
        read("move")?.moves.map(({ page, in: inside, before, after }) => [
          titled(page, around, [
            ...(inside === undefined ? [] : [placeIn("into", inside, around)]),
            ...(before === undefined ? [] : [placeIn("before", before, around)]),
            ...(after === undefined ? [] : [placeIn("after", after, around)]),
          ]),
        ]) ?? null
      );
    case "delete":
      return read("delete")?.pages.map((page) => [titled(page, around)]) ?? null;
    case "restore": {
      const asked = read("restore");
      if (!asked) return null;
      const { pages = [], lastTurn } = asked;
      return [
        ...(lastTurn ? [[t("chats.asked.undoLast")]] : []),
        ...pages.map((each) =>
          saidOf<typeof each>(each, {
            page: (page) => titled(page, around),
            version: (version) => t("chats.asked.toVersion", { version }),
          }),
        ),
      ];
    }
    case "change_database": {
      const asked = read("change_database");
      return asked ? [[titled(asked.database, around), ...setupSaid(around, asked)]] : null;
    }
    case "import_csv":
      return one("import_csv", importSays(around));
    case "find":
      return one("find", findSays(around));
    case "find_photos":
      return one("find_photos", {
        words: inSubject,
        color: (color) =>
          t("chats.asked.photosIn", {
            color: color.startsWith("#")
              ? color
              : t(`chats.asked.photoColors.${color as NamedColour}`),
          }),
        page: (number) => t("chats.asked.photosPage", { number }),
      });
    case "read":
      return one("read", {
        page: pageInSubject(around),
        // The subject has the name in its address.
        attachment: (address) => (attachmentNameFrom(address) === null ? address : []),
        part: inSubject,
        look: () => t("chats.asked.asPictures"),
        under: (title) => t("chats.asked.onlyUnder", { title }),
        rows: () => t("chats.asked.withoutRows"),
        view: (view) => t("chats.asked.onlyView", { view }),
        versions: () => t("chats.asked.itsVersions"),
        version: (version) => t("chats.asked.aVersion", { version }),
        guide: inSubject,
      });
    case "take_over":
      return one("take_over", {
        steps: (numbers) =>
          t("chats.asked.takeOver", { steps: listed(numbers.map(String)), count: numbers.length }),
      });
    case "try_out": {
      const asked = read("try_out");
      if (!asked) return null;
      const { steps = [] } = asked;
      return [
        saidOf<typeof asked>(asked, trySays(around)),
        ...steps.map((step, at) => stepSaid(around, step, at + 1)),
      ];
    }
  }
}
/** The subject has it. */
const inSubject = () => [];
/** The subject has it too, but for what is no address of a Page that is there. */
const pageInSubject =
  ({ titleOf }: Around) =>
  (page: string) =>
    pageIdFrom(page) === null ? (titleOf(page) ?? page) : [];
type NamedColour = (typeof photoColours)[number];

const titled = (
  address: string,
  { titleOf }: Around,
  where: readonly string[] = [],
): AskedLine => ({
  is: "title",
  title: titleOf(address) ?? capitalized(t("chats.asked.notThere")),
  where,
});

/** A place as Claude names it: a Page by its address, or in words. */
function placeIn(
  word: "in" | "into" | "before" | "after",
  place: string,
  { titleOf }: Around,
): string {
  const title = titleOf(place);
  return title === null && (word === "in" || word === "into") && isOwnPlace(place)
    ? t(`chats.asked.${word}${places[place]}`)
    : t(`chats.asked.${word}`, { place: title ?? place });
}
const places = { project: "Project", workspace: "Workspace" } as const;
const isOwnPlace = (place: string): place is keyof typeof places => Object.hasOwn(places, place);

// -- Pages

type Made = LoomToolInput<"create">["pages"][number];
type Edit = LoomToolInput<"edit">["edits"][number];

const madeSaid = (around: Around, asked: Made): AskedLine[] =>
  saidOf<Made>(asked, {
    title: (title, { icon, in: place }) => ({
      is: "title",
      title: pageTitle({ title }),
      icon,
      where: place === undefined ? [] : [placeIn("in", place, around)],
    }),
    icon: () => [],
    in: () => [],
    block: () => t("blocks.aBlock"),
    template: () => t("chats.changed.aTemplate"),
    from: (from) => startsFrom(from, "from", around),
    cover: coverSaid,
    style: (style) => ({ is: "look", look: askedLook(style) }),
    wide: widthSaid,
    database: (database) => [
      t("chats.asked.aDatabase"),
      ...saidOf<typeof database>(database, {
        properties: (properties) => properties.flatMap((each) => newSaid(around, each)),
        dueDate: (property) => t("chats.asked.dueDate", { property }),
      }),
    ],
    values: (values) => valuesSaid(around, values),
    text: (text) => ({ is: "text", text }),
  });

const editSaid = (around: Around, asked: Edit): AskedLine[] =>
  saidOf<Edit>(asked, {
    page: (page) => titled(page, around),
    title: (title) => t("chats.asked.newTitle", { title }),
    icon: (icon) => (icon === null ? t("chats.asked.withoutIcon") : { is: "icon", icon }),
    cover: (cover) => (cover === null ? t("chats.asked.withoutCover") : coverSaid(cover)),
    style: (style) =>
      style === null ? t("chats.asked.withoutStyle") : { is: "look", look: askedLook(style) },
    wide: widthSaid,
    values: (values) => valuesSaid(around, values),
    passages: (passages) =>
      passages.map(({ old, new: words }) => ({ is: "passage", old, new: words })),
  });

const widthSaid = (wide: boolean): string => t(`chats.changed.${wide ? "wide" : "notWide"}`);

/** A row's values as Claude gives them, by Property. */
const valuesSaid = (around: Around, values: NonNullable<Edit["values"]>): string[] =>
  Object.entries(values).map(([property, value]) => `${property}: ${givenInWords(value, around)}`);

/** A cover's gradient as it will look; a picture by its name, as it may not be in Loom yet. */
function coverSaid(cover: NonNullable<Edit["cover"]>): AskedLine[] {
  const { picture, photo, gradient } = cover;
  const isMoved = picture === undefined && photo === undefined && gradient === undefined;
  return [
    ...(isMoved ? [t("chats.asked.coverMoved")] : []),
    ...saidOf<typeof cover>(cover, {
      picture: (from) => `${t("chats.asked.cover")} ${attachmentNameFrom(from) ?? from}`,
      photo: (number) => ({ is: "photo", photo: number }),
      gradient: (colours, { angle = 135 }) => ({ is: "gradient", colours, angle }),
      angle: (angle) => (gradient ? [] : t("chats.asked.coverAngle", { angle })),
      height: (height) => t(`chats.asked.coverHeight.${height}`),
      at: (at) => t("chats.asked.coverAt", { percent: inPercent(at / 100) }),
    }),
  ];
}

// -- looking

type Where = NonNullable<LoomToolInput<"find">["where"]>[number];

const findSays = (around: Around): Says<LoomToolInput<"find">> => ({
  words: inSubject,
  in: (place) => (pageIdFrom(place) === null ? capitalized(placeIn("in", place, around)) : []),
  where: (conditions, { match = "all" }) =>
    t("chats.asked.findWhere", {
      conditions: conditions
        .map((condition) => whereInWords(around, condition).join(t("databases.holds.and")))
        .join(t(match === "all" ? "databases.holds.and" : "databases.holds.or")),
    }),
  match: (match, { where = [] }) => (where.length > 1 ? [] : t(`chats.asked.findMatch.${match}`)),
  sorts: (sorts) => t("chats.asked.findSorted", { properties: sortsInWords(sorts) }),
  totals: (totals) => t("chats.asked.findTotals", { totals: totals.map(totalInWords).join(", ") }),
  groups: (groups) => t("chats.asked.findGroups", { groups: groupsInWords(groups) }),
  tasks: ({ from, to }) => {
    const [first, last] = [from, to].map((each) => each && dayInWords(each));
    if (first && last) return t("chats.asked.findTasks.between", { from: first, to: last });
    if (first) return t("chats.asked.findTasks.from", { from: first });
    return last ? t("chats.asked.findTasks.until", { to: last }) : t("chats.asked.findTasks.all");
  },
  changedSince: (day) => t("chats.asked.findChanged", { day: dayInWords(day) }),
  list: (list) => t(`chats.asked.findList.${list}`),
  after: (count) => t("chats.asked.findAfter", { count }),
});

/** "State is Done", "Due is 2026-12-28 or more", a text for each. */
function whereInWords(around: Around, asked: Where): string[] {
  const { property } = asked;
  const tested = (test: "is" | "not" | "empty" | "filled", value?: string) =>
    [property, testInWords(test), value].filter(Boolean).join(" ");
  const said = saidOf<Where>(asked, {
    property: () => [],
    is: (is) => (is === null ? tested("empty") : tested("is", givenInWords(is, around))),
    not: (not) => (not === null ? tested("filled") : tested("not", givenInWords(not, around))),
    from: (from) => t("chats.asked.fromOn", { property, value: givenInWords(from, around) }),
    to: (to) => t("chats.asked.upTo", { property, value: givenInWords(to, around) }),
    words: (title) => [property, testInWords("contains"), t("common.quoted", { title })].join(" "),
  }) as string[];
  return said.length > 0 ? said : [property];
}

// -- a file, and a copy

type Import = LoomToolInput<"import_csv">;

const importSays = (around: Around): Says<Import> => ({
  // The subject has only its name.
  file: (file) => (attachmentNameFrom(file) !== null || fileNameOf(file) === file ? [] : file),
  database: pageInSubject(around),
  title: (title, { database, columns }) =>
    database === undefined && columns ? [] : t("chats.asked.newTitle", { title }),
  in: (place) => `${t("chats.asked.newDatabase")} ${placeIn("in", place, around)}`,
  columns: (columns) =>
    columns.map(({ column, to, type, look }) => {
      if (type) {
        const property = newInWords({ name: to, type, look });
        return t("chats.asked.becomesNew", { column, property });
      }
      const becomes = t("chats.asked.becomes", { column, property: to });
      return look ? `${becomes}, ${lookOf.look(look)}` : becomes;
    }),
  sameBy: (columns) =>
    columns.length === 0
      ? t("chats.asked.allNew")
      : t("chats.asked.same", { columns: listed(columns), count: columns.length }),
  numbers: (way) => t(`chats.asked.numbers.${way}`),
  days: (first) => t(`chats.asked.days.${first}`),
  delimiter: (sign) =>
    t("chats.asked.delimiter", { sign: sign === "\t" ? t("chats.asked.tab") : sign }),
  namesIn: (line) =>
    line === null ? t("chats.asked.noNames") : t("chats.asked.namesIn", { line }),
  misfits: (then) => t(then === "empty" ? "chats.asked.misfitsEmpty" : "chats.asked.misfitsOut"),
});

type TryOut = LoomToolInput<"try_out">;

const trySays = (around: Around): Says<TryOut> => ({
  // Each has lines of its own.
  steps: () => [],
  goOn: () => t("chats.asked.goOn"),
  database: (database, { steps, goOn }) =>
    steps || goOn
      ? { is: "title", title: titleIn(database, around) }
      : pageInSubject(around)(database),
  button: (button) => t("chats.asked.tryButton", { button }),
  reminders: (count) => t("chats.asked.tryReminders", { count }),
  rows: (rows) =>
    t("chats.asked.tryRows", { rows: listed(rows.map((row) => titleIn(row, around))) }),
});

/** One step on the copy, by the same words as if it were asked for by itself. */
function stepSaid(
  { titleOf, today }: Around,
  { tool, input }: NonNullable<TryOut["steps"]>[number],
  number: number,
): AskedLine[] {
  const around: Around = { titleOf: (address) => newOnCopy(address) ?? titleOf(address), today };
  const does: AskedLine = { is: "title", title: t(`chats.asked.steps.${tool}`, { number }) };
  if (tool === "press") {
    const { page, button, ...others } = input;
    if (typeof page !== "string" || typeof button !== "string") return [does, ...asGiven(input)];
    const where = [t("chats.asked.in", { place: titleIn(page, around) })];
    return [
      { is: "title", title: t("chats.asked.steps.pressOne", { number, button }), where },
      ...asGiven(others),
    ];
  }
  if (tool === "to_day") {
    const { day, ...others } = input;
    if (typeof day !== "string" || !isDayText.test(day)) return [does, ...asGiven(input)];
    const title = t("chats.asked.steps.toDay", { number, day: dayInWords(day) });
    return [{ is: "title", title }, ...asGiven(others)];
  }
  const found = tool === "find" ? loomToolAsked("find", input) : undefined;
  if (found) {
    const { words, in: place, ...others } = found;
    const title = words ? t("chats.asked.steps.findWords", { number, words }) : does.title;
    return [
      { is: "title", title, where: place === undefined ? [] : [placeIn("in", place, around)] },
      ...saidOf<typeof found>(others, findSays(around)),
      ...notKnown("find", input),
    ];
  }
  const lines = askedOf(tool, input, around).flat();
  return [does, ...lines.flatMap((line) => (isSubject(line) ? readSaid(input, around) : line))];
}
const isSubject = (line: AskedLine) => typeof line !== "string" && line.is === "subject";
const asGiven = (input: Input) =>
  Object.entries(input).map(([field, value]) => unsaid(field, value));

/** What a step reads, which may be no Page that could be opened. */
function readSaid(input: Input, around: Around): AskedLine[] {
  const { page, attachment, part } = loomToolAsked("read", input) ?? {};
  return [
    ...(page === undefined || pageIdFrom(page) === null ? [] : [titleIn(page, around)]),
    ...(attachment === undefined ? [] : [attachmentNameFrom(attachment) ?? attachment]),
    ...(part === undefined ? [] : [t("chats.call.part", { part })]),
  ];
}
const isDayText = /^\d{4}-\d\d-\d\d$/;

/** "new Page 1 of the copy" for what a step before it made; null for any other address. */
function newOnCopy(address: string): string | null {
  const [, number] = /^(?:\S*\/)?pages\/new-(\d+)$/.exec(address.trim()) ?? [];
  return number === undefined ? null : t("chats.asked.newOnCopy", { number });
}
