// What Claude asks of a Database's setup, in words: its Properties, its Views, and what goes
// for all of its rows. What was done to one says `setupInWords` (@loom/databases), by ids;
// here everything goes by the names that Claude gives.

import {
  attachmentNameFrom,
  pageIdFrom,
  statusParts,
  type Day,
  type LoomToolInput,
  type OptionColour,
} from "@loom/contract";
import {
  dayInWords,
  filterInWords,
  lookName,
  optionColourName,
  partName,
  remindersInWords,
  repeatInWords,
  setsInWords,
  testInWords,
  totalKindName,
  typeName,
  valueInWords,
} from "@loom/databases";
import { either, listed, t } from "@loom/language";
import { saidOf, unsaid, type AskedLine, type Says, type TitleOf } from "./asked-line.ts";

/** What the words go by, beside what is asked. */
export interface Around {
  titleOf: TitleOf;
  /** Undefined until it is known. */
  today?: Day | undefined;
}

type Asked = LoomToolInput<"change_database">;
type Item<List> = NonNullable<List> extends readonly (infer Each)[] ? Each : never;
type New = Item<Asked["add"]>;
type Changed = Item<Asked["change"]>;
type Choice = Item<Changed["choices"]>;
type View = Item<Asked["views"]>;
type Repeats = Item<Asked["repeats"]>;
type Condition = Exclude<Item<View["filters"]>, { filters: unknown }>;
type Value = NonNullable<LoomToolInput<"edit">["edits"][number]["values"]>[string];

/** What a Page is called within a line. */
export const titleIn = (address: string, { titleOf }: Around): string =>
  titleOf(address) ?? t("chats.asked.notThere");

/** All of a number, as the person writes them. */
export const numberInWords = (value: number): string =>
  valueInWords({ type: "number" }, value, { whole: true });

/** A value as Claude gives it, its Pages and files by their names. */
export function givenInWords(value: Value, { titleOf }: Around): string {
  const words = [value].flat().map((each) => {
    if (each === null) return "";
    if (typeof each === "boolean") return t(each ? "databases.yes" : "databases.no");
    if (typeof each === "number") return numberInWords(each);
    return (pageIdFrom(each) && titleOf(each)) || attachmentNameFrom(each) || each;
  });
  return words.join(", ") || t("chats.asked.empty");
}

// -- Properties

type Set = Item<New["sets"]>;
/** "today" and "today + 7", as `change_database` takes them. */
const todayIn = /^\s*today\s*(?:([+-])\s*(\d{1,5})\s*(?:days?)?\s*)?$/i;

/** "Status to Done", "Finished to today". */
function setInWords({ property, to }: Set, of: "button" | "rule", around: Around): string {
  if (typeof to === "object" && to !== null && !Array.isArray(to)) {
    const value = numberInWords(Math.abs(to.add));
    return t(to.add < 0 ? "databases.buttons.less" : "databases.buttons.more", { property, value });
  }
  if (to === null) return t("databases.buttons.toNothing", { property });
  const [isToday, sign, days] = (typeof to === "string" && todayIn.exec(to)) || [];
  if (isToday === undefined) {
    return t("databases.buttons.to", { property, value: givenInWords(to, around) });
  }
  const count = Number(days ?? 0);
  if (count === 0) {
    return t(of === "button" ? "databases.buttons.toPressDay" : "databases.buttons.toToday", {
      property,
    });
  }
  const isBefore = sign === "-";
  return of === "button"
    ? t(isBefore ? "databases.buttons.toDaysBefore" : "databases.buttons.toDaysAfter", {
        property,
        count,
      })
    : t(isBefore ? "databases.rules.toDaysAgo" : "databases.rules.toDaysOn", { property, count });
}

/** What a Property holds or does, a line for each: said alike of a new one and of one that is there. */
const settingsOf = (
  property: string,
  around: Around,
): Says<
  Pick<
    Changed,
    "formula" | "sets" | "remind" | "setToToday" | "rules" | "filledByClaude" | "sprintsBy"
  >
> => ({
  formula: (formula) => t("chats.asked.formula", { property, formula }),
  sets: (sets) =>
    sets.length === 0
      ? t("chats.asked.pressesNothing", { property })
      : t("chats.asked.presses", {
          property,
          sets: setsInWords(sets.map((set) => setInWords(set, "button", around))),
        }),
  remind: (reminders) =>
    reminders.length === 0
      ? t("chats.asked.remindsOfNothing", { property })
      : t("chats.asked.reminds", { property, when: remindersInWords(reminders) }),
  setToToday: ({ newRows, whenChanged }) => {
    const when = [
      ...(newRows ? [t("databases.today.eachRow")] : []),
      ...(whenChanged.length > 0
        ? [t("databases.today.changes", { names: either(whenChanged) })]
        : []),
    ];
    return when.length === 0
      ? t("chats.asked.neverToday", { property })
      : t("chats.asked.today", { property, when: listed(when) });
  },
  rules: (rules) =>
    rules.length === 0
      ? t("chats.asked.noRules", { property })
      : rules.map(({ becomes, sets }) => {
          const value =
            typeof becomes === "string"
              ? becomes
              : t(becomes ? "databases.checked" : "databases.notChecked");
          const does =
            sets.length === 0
              ? t("chats.asked.ruleSetsNothing", { value })
              : t("databases.rules.sets", {
                  value,
                  sets: setsInWords(sets.map((set) => setInWords(set, "rule", around))),
                });
          return `${property}: ${does}`;
        }),
  filledByClaude: (ask) =>
    ask === null
      ? t("chats.asked.noFill", { property })
      : `${property}: ${ask ? t("databases.holds.fillAs", { ask }) : t("databases.holds.fill")}`,
  sprintsBy: (date) =>
    date === null
      ? t("chats.asked.noSprints", { property })
      : t("chats.asked.sprints", { property, date }),
});

type Look = Pick<Changed, "look" | "decimals" | "bar" | "prefix">;
/** "shown as Euro", "with 2 decimals", "with a bar up to 100%" */
export const lookOf = {
  prefix: (prefix) =>
    prefix
      ? t("chats.asked.prefix", { id: valueInWords({ type: "id", prefix }, 12) })
      : t("chats.asked.noPrefix"),
  look: (look) =>
    t("chats.asked.shownAs", {
      look: look === null ? t("chats.asked.plainNumber") : lookName(look),
    }),
  decimals: (count) =>
    count === null
      ? t("chats.asked.decimalsAsNeeded")
      : count === 0
        ? t("chats.asked.noDecimals")
        : t("chats.asked.decimals", { count }),
  bar: (bar, { look }) =>
    bar === null
      ? t("chats.asked.noBar")
      : t("chats.asked.bar", {
          top: valueInWords({ type: "number", look: look ?? undefined }, bar, { whole: true }),
        }),
} satisfies Says<Look>;
/** "Wood (Choice: Oak, Ash)"; of a Status what each counts as, and what it makes of the rows. */
export function newInWords(given: New): string {
  const { name, type, choices = [], statuses = {}, single, hidden } = given;
  const values = choices.map((each) =>
    typeof each === "string"
      ? each
      : `${each.name} (${optionColourName(each.colour).toLowerCase()})`,
  );
  const parts = statusParts.flatMap((part) =>
    statuses[part]?.length ? [`${partName(part)}: ${statuses[part].join(", ")}`] : [],
  );
  const more = [
    ...(single ? [t("chats.asked.atMostOne")] : []),
    ...saidOf<Look>(given, lookOf).map(String),
    ...(hidden ? [t("chats.asked.hiddenOnPages")] : []),
  ];
  if (type === "status") {
    return [t("chats.asked.status", { name }), ...parts, ...values, ...more].join("; ");
  }
  const about = `${typeName(type)}${values.length > 0 ? `: ${values.join(", ")}` : ""}`;
  return `${name} (${[about, ...parts, ...more].join(", ")})`;
}

const saidWithName = () => [];

/** A new Property: what fits behind its name there, and a line for each thing that doesn't. */
export const newSaid = (around: Around, asked: New): AskedLine[] =>
  saidOf<New>(asked, {
    name: (_, property) =>
      [
        t("chats.asked.addProperty", { property: newInWords(property) }),
        property.linksTo !== undefined &&
          t("chats.asked.onlyFrom", { database: titleIn(property.linksTo, around) }),
        property.otherSideOf !== undefined &&
          t("chats.asked.otherSideOf", { property: property.otherSideOf }),
      ]
        .filter(Boolean)
        .join(""),
    type: saidWithName,
    choices: saidWithName,
    statuses: saidWithName,
    linksTo: saidWithName,
    otherSideOf: saidWithName,
    single: saidWithName,
    look: saidWithName,
    decimals: saidWithName,
    bar: saidWithName,
    prefix: saidWithName,
    hidden: saidWithName,
    ...settingsOf(asked.name, around),
  });

/** What is asked of a Property that is there, by its name before. */
const changedSaid = (around: Around, asked: Changed): AskedLine[] => {
  const { property } = asked;
  const itsLook = (words: string) => `${property}: ${words}`;
  return saidOf<Changed>(asked, {
    property: () => [],
    delete: () => t("chats.asked.deleteProperty", { property }),
    name: (to) => t("chats.asked.renameProperty", { from: property, to }),
    type: (type, { emptying = 0 }) => {
      const change = t("chats.asked.type", { property, type: typeName(type) });
      return emptying > 0 ? `${change}. ${t("chats.asked.loses", { count: emptying })}` : change;
    },
    emptying: (count, { type }) =>
      type === undefined ? `${property}: ${t("chats.asked.loses", { count })}` : [],
    linksTo: (database) =>
      database === null
        ? t("chats.asked.linkAny", { property })
        : `${t("chats.asked.linkPages", { property })}${t("chats.asked.onlyFrom", { database: titleIn(database, around) })}`,
    single: (single) => t(`chats.asked.${single ? "linkOne" : "linkSeveral"}`, { property }),
    prefix: (to) => itsLook(lookOf.prefix(to)),
    look: (to) => itsLook(lookOf.look(to)),
    decimals: (to) => itsLook(lookOf.decimals(to)),
    bar: (to) => itsLook(lookOf.bar(to, asked)),
    hidden: (hidden) => t(`chats.asked.${hidden ? "hide" : "show"}`, { property }),
    ...settingsOf(property, around),
    choices: (choices) =>
      choices
        .map(choiceInWords)
        .filter(Boolean)
        .map((words) => `${property}: ${words}`),
  });
};

/** "rename Oak to Old oak, put it under Done" */
function choiceInWords(asked: Choice): string {
  return saidOf<Choice>(asked, {
    choice: () => [],
    delete: (_, { choice = "" }) => t("chats.asked.choice.delete", { choice }),
    name: (name, { choice }) =>
      choice === undefined
        ? t("chats.asked.choice.add", { name })
        : t("chats.asked.choice.rename", { from: choice, to: name }),
    part: (part, { choice }) =>
      choice === undefined
        ? t("chats.asked.choice.itUnder", { part: partName(part) })
        : t("chats.asked.choice.under", { choice, part: partName(part) }),
    colour: (colour, { choice }) => colourInWords(choice, colour),
    before: (before, { choice }) => placeInWords(choice, before),
  }).join(", ");
}

/** "make Oak green", "make it green"; a new one without a colour goes without saying. */
function colourInWords(choice: string | undefined, colour: OptionColour | null): string[] {
  if (colour === null) {
    return choice === undefined ? [] : [t("chats.asked.choice.noColor", { choice })];
  }
  const color = optionColourName(colour).toLowerCase();
  return [
    choice === undefined
      ? t("chats.asked.choice.itsColor", { color })
      : t("chats.asked.choice.color", { choice, color }),
  ];
}

/** "put Oak before Ash", "put it last" */
function placeInWords(choice: string | undefined, before: string | null): string {
  if (before === null) {
    return choice === undefined
      ? t("chats.asked.choice.itLast")
      : t("chats.asked.choice.last", { choice });
  }
  return choice === undefined
    ? t("chats.asked.choice.itBefore", { before })
    : t("chats.asked.choice.before", { choice, before });
}

// -- Views

/** "State is not any under Done", "Hours is less than 3" */
const conditionInWords = (asked: Condition): string =>
  saidOf<Condition>(asked, {
    property: (property) => property,
    test: testInWords,
    value: (value) => value,
    part: (part) => t("databases.anyUnder", { part: partName(part) }),
    number: numberInWords,
    words: (title) => t("common.quoted", { title }),
    day: (day) => dayInWords(day),
  }).join(" ");

const conditionsInWords = (asked: Required<Pick<View, "match" | "filters">>): string =>
  filterInWords<Condition>(asked, conditionInWords);

/** "Hours (the other way around), then Title" */
export const sortsInWords = (sorts: NonNullable<View["sorts"]>): string =>
  sorts
    .map(({ property, down }) => (down ? t("chats.asked.view.otherWay", { property }) : property))
    .join(t("databases.holds.next"));

/** "the month of Due", "State" */
export const groupsInWords = ({ property, step }: NonNullable<View["groups"]>): string =>
  step
    ? t("databases.holds.stepOf", { step: t(`databases.stepsWithin.${step}`), property })
    : property;

/** "Sum Hours", "Count (as “Jobs”)" */
export function totalInWords({ property, total, label }: Item<View["totals"]>): string {
  const kind = totalKindName(total);
  const words =
    total === "count" && property === "Title"
      ? kind
      : t("databases.totalNamed", { total: kind, property });
  return label === undefined ? words : t("chats.asked.view.labeled", { total: words, label });
}

/** What is asked of one View, a line for each thing: "“Open”: rows where State is not any under Done". */
function viewSaid({ titleOf }: Around, asked: View): AskedLine[] {
  const view = asked.name ?? asked.view ?? "";
  const made =
    asked.view === undefined && !asked.delete ? [t("chats.asked.view.add", { view })] : [];
  const lines = saidOf<View>(asked, {
    view: () => [],
    delete: () => t("chats.asked.view.delete", { view: asked.view ?? "" }),
    name: (to) =>
      asked.view === undefined ? [] : t("chats.asked.view.rename", { from: asked.view, to }),
    before: (before) =>
      before === null
        ? t("chats.asked.view.last", { view })
        : t("chats.asked.view.before", { view, before }),
    layout: (layout) => t(`chats.asked.view.layouts.${layout}`, { view }),
    block: (block) => t("chats.asked.view.drawnBy", { view, block: titleIn(block, { titleOf }) }),
    columnsFrom: (property) => t("chats.asked.view.columnsFrom", { view, property }),
    on: (property) => t("chats.asked.view.daysFrom", { view, property }),
    under: (property) =>
      property === null
        ? t("chats.asked.view.noSubItems", { view })
        : t("chats.asked.view.subItems", { view, property }),
    groups: (groups) =>
      groups === null
        ? t("chats.asked.view.ungrouped", { view })
        : t("chats.asked.view.grouped", { view, groups: groupsInWords(groups) }),
    folded: (folded) =>
      folded.length === 0
        ? t("chats.asked.view.noneFolded", { view })
        : t("chats.asked.view.folded", {
            view,
            columns: folded.map((each) => each ?? t("chats.asked.view.withoutValue")).join(", "),
          }),
    chart: (chart) =>
      saidOf<typeof chart>(chart, {
        kind: (kind) => t(`databases.did.draws.${kind}`, { view }),
        running: (running) => t(`chats.asked.view.${running ? "addedUp" : "notAddedUp"}`, { view }),
      }),
    gallery: (gallery) =>
      saidOf<typeof gallery>(gallery, {
        size: (size) => t(`chats.asked.view.cards.${size}`, { view }),
        preview: (preview) => t(`chats.asked.view.${preview ? "preview" : "noPreview"}`, { view }),
      }),
    calendar: (calendar) =>
      saidOf<typeof calendar>(calendar, {
        step: (step) => t(`chats.asked.view.stretch.${step}`, { view }),
      }),
    timeline: (timeline) =>
      saidOf<typeof timeline>(timeline, {
        until: (property) =>
          property === null
            ? t("chats.asked.view.noUntil", { view })
            : t("chats.asked.view.until", { view, property }),
        step: (step) => t(`chats.asked.view.stretch.${step}`, { view }),
      }),
    opens: (opens) => t(`chats.asked.view.opens.${opens ?? "usual"}`, { view }),
    tiles: (tiles) =>
      tiles.length === 0
        ? t("chats.asked.view.noTiles", { view })
        : t("chats.asked.view.tiles", {
            view,
            count: tiles.length,
            views: tiles
              .map((each) =>
                each.wide ? t("chats.asked.view.wide", { view: each.view }) : each.view,
              )
              .join(", "),
          }),
    filters: (filters, { match = "all" }) => {
      if (filters.length === 0) return t("chats.asked.view.everyRow", { view });
      // One that is there keeps the `match` it has, which the call doesn't say.
      if (asked.match === undefined && asked.view !== undefined && filters.length > 1) {
        const each = filters.map((one) => conditionsInWords({ match, filters: [one] }));
        return t("chats.asked.view.conditions", { view, conditions: each.join("; ") });
      }
      const conditions = conditionsInWords({ match, filters });
      return t("chats.asked.view.rowsWhere", { view, conditions });
    },
    match: (match, { filters }) =>
      filters?.length ? [] : t(`chats.asked.view.${match}`, { view }),
    sorts: (sorts) =>
      sorts.length === 0
        ? t("chats.asked.view.byHand", { view })
        : t("chats.asked.view.sorted", {
            view,
            properties: sortsInWords(sorts),
          }),
    totals: (totals) =>
      totals.length === 0
        ? t("chats.asked.view.noTotals", { view })
        : t("chats.asked.view.totals", { view, totals: totals.map(totalInWords).join(", ") }),
    colours: (colours) =>
      colours.length === 0
        ? t("chats.asked.view.noColors", { view })
        : colours.map(({ colour, ...condition }) =>
            t("chats.asked.view.colored", {
              view,
              color: t(`databases.colorsWithin.${colour}`),
              asked: conditionInWords(condition),
            }),
          ),
    shown: (shown) =>
      t("chats.asked.view.shows", {
        view,
        names: [t("chats.asked.view.theTitle"), ...shown].join(", "),
      }),
    widths: (widths) =>
      t("chats.asked.view.widths", {
        view,
        widths: Object.entries(widths)
          .map(([property, pixels]) =>
            pixels === null
              ? t("chats.asked.view.fits", { property })
              : t("chats.asked.view.width", { property, pixels }),
          )
          .join(", "),
      }),
    wrapped: (wrapped) =>
      wrapped.length === 0
        ? t("chats.asked.view.noneWrapped", { view })
        : t("chats.asked.view.wrapped", { view, names: wrapped.join(", ") }),
  });
  return [...made, ...lines];
}

// -- what goes for all of its rows

const weekdays = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

const saidWithRepeat = () => [];

/** "“Pay the rent” makes rows by itself: every month on the 1st, a year ahead" */
function repeatSaid(around: Around, asked: Repeats): AskedLine[] {
  const template = titleIn(asked.template, around);
  if (asked.stop) return [t("databases.did.repeatsNoMore", { template })];
  const { unit = "month", every = 1, ahead = 0, each } = asked;
  const from = asked.from ?? around.today;
  const on = asked.weekdays?.map((day) => weekdays.indexOf(day) + 1);
  const repeat =
    from === undefined
      ? t(`repeats.every.${unit}`, { count: every })
      : repeatInWords(
          {
            unit,
            every,
            ahead,
            from,
            until: asked.until,
            weekdays: on,
            monthday: asked.monthday,
            each: each && { ...each, takes: [] },
          },
          undefined,
          each,
        );
  const fromThen = asked.from && t("repeats.from", { day: dayInWords(asked.from) });
  return saidOf<Repeats>(asked, {
    template: () =>
      t("chats.asked.repeats", {
        template,
        repeat: [repeat, fromThen].filter(Boolean).join(", "),
      }),
    stop: saidWithRepeat,
    every: saidWithRepeat,
    unit: saidWithRepeat,
    from: saidWithRepeat,
    until: saidWithRepeat,
    ahead: saidWithRepeat,
    // Those of another unit have no part in when it repeats.
    weekdays: (days) => (unit === "week" ? [] : unsaid("weekdays", days)),
    monthday: (day) => (unit === "month" ? [] : unsaid("monthday", day)),
    date: (property) =>
      property === null
        ? t("chats.asked.repeatNoDay", { template })
        : t("chats.asked.repeatDay", { template, property }),
    each: ({ takes = [] }) =>
      takes.map(({ property, from: over }) =>
        t("chats.asked.repeatTakes", { template, property, from: over }),
      ),
  });
}

/** What every new row starts from. */
export const startsFrom = (
  from: string | null,
  which: "from" | "everyFrom",
  around: Around,
): string =>
  from === null
    ? t(`chats.asked.${which}None`)
    : t(`chats.asked.${which}`, { template: titleIn(from, around) });

/** All that is asked of a Database, but for which one it is. */
export const setupSaid = (around: Around, asked: Asked): AskedLine[] =>
  saidOf<Asked>(asked, {
    database: () => [],
    add: (added) => added.flatMap((each) => newSaid(around, each)),
    change: (changed) => changed.flatMap((each) => changedSaid(around, each)),
    dueDate: (property) =>
      property === null ? t("chats.asked.noDueDate") : t("chats.asked.dueDate", { property }),
    waits: (waits) =>
      waits === null
        ? t("chats.asked.waitNoMore")
        : [
            ...saidOf<typeof waits>(waits, {
              by: (property) => t("chats.asked.waitBy", { property }),
              starts: (property) => t("chats.asked.waitMoves", { property }),
              ends: (property) => t("chats.asked.waitEnds", { property }),
            }),
            ...(waits.starts === undefined ? [t("chats.asked.waitStays")] : []),
          ],
    views: (views) => views.flatMap((each) => viewSaid(around, each)),
    newRowsFrom: (from) => startsFrom(from, "everyFrom", around),
    quickNote: (names) =>
      names === null
        ? t("chats.asked.quickNoteUsual")
        : names.length === 0
          ? t("chats.asked.quickNoteTitle")
          : t("chats.asked.quickNote", {
              names: listed([t("chats.asked.quickNoteOwnTitle"), ...names]),
            }),
    repeats: (repeats) => repeats.flatMap((each) => repeatSaid(around, each)),
  });
