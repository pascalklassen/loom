// What Claude wants to do to Pages, whole, on the card that asks: seen only when a
// rule of the person's own has a tool of Loom's ask first.

import { capitalized } from "../words.ts";
import {
  attachmentNameFrom,
  drawnIcon,
  imageTypeOf,
  loomToolAsked,
  pageIdFrom,
  pageTitle,
  type LoomToolInput,
  type LoomToolName,
  type NumberLook,
  type OptionColour,
  type PropertyType,
  statusParts,
} from "@loom/contract";
import {
  dayInWords,
  filterInWords,
  lookName,
  optionColourName,
  partName,
  testInWords,
  typeName,
  valueInWords,
} from "@loom/databases";
import { inFigures, listed, t } from "@loom/language";
import { linesIn, pictureLinesIn } from "@loom/pages";
import { use, type ComponentProps, type ReactNode } from "react";
import { Around } from "../around.tsx";
import { Markdown } from "../code/markdown.tsx";
import { PhotoServerContext } from "../photos/photo-server.ts";
import { CoverSample } from "../pages/cover-strip.tsx";
import { AskedLook } from "../pages/look-words.tsx";
import { PickedIcon } from "../pages/page-icon.tsx";
import { usePageTitle } from "../pages/page-link.tsx";
import { LoomToolSubject } from "./loom-tool-line.tsx";

/** The question over the card. */
export function askingAbout(tool: LoomToolName, input: Record<string, unknown>): string {
  if (tool === "find") return t("chats.asks.find");
  if (tool === "find_photos") return t("chats.asks.findPhotos");
  if (tool === "read") {
    const { attachment } = input;
    if (typeof attachment !== "string") return t("chats.asks.readPage");
    const isPicture = imageTypeOf(attachmentNameFrom(attachment) ?? "") !== null;
    return t(isPicture ? "chats.asks.lookAt" : "chats.asks.readFile");
  }
  if (tool === "change_database") return t("chats.asks.setUp");
  if (tool === "try_out") {
    return t(input["steps"] ? "chats.asks.tryCopy" : "chats.asks.tryDatabase");
  }
  if (tool === "import_csv") {
    return t(Array.isArray(input["columns"]) ? "chats.asks.importFile" : "chats.asks.readFile");
  }
  const [pages] = Object.values(input);
  return t(`chats.asks.${tool}`, {
    count: Array.isArray(pages) && pages.length > 1 ? pages.length : 1,
  });
}
const onlyLook = ["find", "find_photos", "read", "try_out"] as const;
type OnlyLooks = (typeof onlyLook)[number];
const changesNothing = (tool: LoomToolName): tool is OnlyLooks =>
  onlyLook.some((each) => each === tool);

/** What the call is about. */
export function AskedOfPages({
  tool,
  input,
}: {
  tool: LoomToolName;
  input: Record<string, unknown>;
}) {
  const asked = changesNothing(tool) ? null : wanted(tool, input);
  if (!asked) {
    return (
      <p className="flex flex-wrap items-center gap-x-2">
        <LoomToolSubject tool={tool} input={input} />
      </p>
    );
  }
  return (
    <ul
      aria-label={t("chats.asked.pages")}
      // It scrolls by itself, so the keyboard has to reach it.
      tabIndex={0}
      className="flex max-h-72 flex-col gap-3 overflow-y-auto rounded-lg bg-background px-4 py-3 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {asked.map((each, at) => (
        <li key={at} className="flex flex-col gap-2">
          {each}
        </li>
      ))}
    </ul>
  );
}

type AskedCover = LoomToolInput<"edit">["edits"][number]["cover"];

/** A cover's gradient as it will look; a picture by its name, as it may not be in Loom yet. */
function AskedCover({ cover }: { cover: NonNullable<AskedCover> | null }) {
  const photos = use(PhotoServerContext);
  if (cover === null) return <p>{t("chats.asked.withoutCover")}</p>;
  const { picture, photo, gradient, angle = 135 } = cover;
  if (photo !== undefined) {
    return (
      <p className="flex flex-wrap items-center gap-2">
        {t("chats.asked.cover")}
        <img
          src={photos.url(photo)}
          alt={t("photos.numbered", { number: String(photo) })}
          className="h-8 w-24 max-w-full rounded-md object-cover"
        />
      </p>
    );
  }
  if (gradient) {
    const of = { type: "gradient", colours: gradient, angle } as const;
    return (
      <p className="flex flex-wrap items-center gap-2">
        {t("chats.asked.cover")} <CoverSample cover={{ of, height: "low", at: 50 }} />
      </p>
    );
  }
  if (picture === undefined) return <p>{t("chats.asked.coverMoved")}</p>;
  const name = attachmentNameFrom(picture) ?? picture.split(/[\\/]/).at(-1)!;
  return (
    <p>
      {t("chats.asked.cover")} {name}
    </p>
  );
}

/** An icon Claude asks for, in a line. What is none will be refused, and stands as it was given. */
const AskedIcon = ({ icon }: { icon: string }) =>
  drawnIcon(icon) ? <PickedIcon icon={icon} className="inline size-4 align-text-bottom" /> : icon;

/** A piece for each Page; null for a call that doesn't fit, which will be refused. */
function wanted(tool: Exclude<LoomToolName, OnlyLooks>, input: unknown): ReactNode[] | null {
  const read = <Name extends LoomToolName>(name: Name) => loomToolAsked(name, input);
  switch (tool) {
    case "create":
      return (
        read("create")?.pages.map(
          ({
            title,
            icon,
            cover,
            style,
            text,
            in: where,
            database,
            block,
            values,
            from,
            template,
          }) => (
            <>
              <p className="font-medium text-strong">
                {icon && <AskedIcon icon={icon} />} {pageTitle({ title })}
                {where !== undefined && <Where word="in" place={where} />}
              </p>
              {block && <p>{t("blocks.aBlock")}</p>}
              {template && <p>{t("chats.changed.aTemplate")}</p>}
              {from !== undefined && <FromTemplate from={from} />}
              {cover && <AskedCover cover={cover} />}
              {style && <AskedLook style={style} />}
              {database && (
                <p>
                  {[
                    t("chats.asked.aDatabase"),
                    ...database.properties.map(({ name }) => name),
                  ].join(", ")}
                </p>
              )}
              <Values values={values} />
              {text && <Markdown text={text} components={{ img: Placed }} />}
            </>
          ),
        ) ?? null
      );
    case "edit":
      return (
        read("edit")?.edits.map(({ page, title, icon, cover, style, values, passages = [] }) => (
          <>
            <Named page={page} />
            {title !== undefined && <p>{t("chats.asked.newTitle", { title })}</p>}
            {icon !== undefined && (
              <p>
                {icon === null ? (
                  t("chats.asked.withoutIcon")
                ) : (
                  <Around text={(shown) => t("chats.asked.newIcon", { icon: shown })}>
                    <AskedIcon icon={icon} />
                  </Around>
                )}
              </p>
            )}
            {cover !== undefined && <AskedCover cover={cover} />}
            {style !== undefined && <AskedLook style={style} />}
            <Values values={values} />
            {passages.map(({ old, new: words }, at) => (
              <p key={at} className="wrap-anywhere whitespace-pre-wrap">
                {old && <del className="page-change">{withPicturesInWords(old)}</del>}
                {words && <ins className="page-change">{withPicturesInWords(words)}</ins>}
              </p>
            ))}
          </>
        )) ?? null
      );
    case "move":
      return (
        read("move")?.moves.map(({ page, in: inside, before, after }) => (
          <Named page={page}>
            {inside !== undefined && <Where word="into" place={inside} />}
            {before !== undefined && <Where word="before" place={before} />}
            {after !== undefined && <Where word="after" place={after} />}
          </Named>
        )) ?? null
      );
    case "delete":
      return read("delete")?.pages.map((page) => <Named page={page} />) ?? null;
    case "change_database": {
      const asked = read("change_database");
      if (!asked) return null;
      return [
        <>
          <Named page={asked.database} />
          {asked.add?.map((property, at) => (
            <p key={`add ${at}`}>
              {t("chats.asked.addProperty", { property: newInWords(property) })}
              {property.linksTo !== undefined && <OnlyFrom database={property.linksTo} />}
              {property.otherSideOf !== undefined &&
                t("chats.asked.otherSideOf", { property: property.otherSideOf })}
            </p>
          ))}
          {asked.change?.flatMap(({ property, choices = [], ...to }, at) =>
            [
              ...(to.delete ? [t("chats.asked.deleteProperty", { property })] : []),
              ...(to.name === undefined
                ? []
                : [t("chats.asked.renameProperty", { from: property, to: to.name })]),
              ...(to.type === undefined ? [] : [typeInWords(property, to.type, to.emptying)]),
              ...(to.linksTo === undefined
                ? []
                : [
                    to.linksTo === null ? (
                      t("chats.asked.linkAny", { property })
                    ) : (
                      <>
                        {t("chats.asked.linkPages", { property })}
                        <OnlyFrom database={to.linksTo} />
                      </>
                    ),
                  ]),
              ...(to.single === undefined
                ? []
                : [t(`chats.asked.${to.single ? "linkOne" : "linkSeveral"}`, { property })]),
              ...lookInWords(to).map((words) => `${property}: ${words}`),
              ...(to.hidden === undefined
                ? []
                : [t(`chats.asked.${to.hidden ? "hide" : "show"}`, { property })]),
              ...choices.map((choice) => `${property}: ${choiceInWords(choice)}`),
            ].map((line, index) => <p key={`change ${at} ${index}`}>{line}</p>),
          )}
          {asked.views?.flatMap((view, at) =>
            viewInWords(view).map((line, index) => <p key={`view ${at} ${index}`}>{line}</p>),
          )}
          {asked.newRowsFrom !== undefined && <FromTemplate every from={asked.newRowsFrom} />}
        </>,
      ];
    }
    case "import_csv": {
      const asked = read("import_csv");
      if (!asked?.columns) return null;
      return [
        <>
          <p className="flex flex-wrap items-center gap-x-2">
            <LoomToolSubject tool="import_csv" input={asked} />
          </p>
          {asked.in !== undefined && (
            <p>
              {t("chats.asked.newDatabase")} <Where word="in" place={asked.in} />
            </p>
          )}
          {asked.columns.map(({ column, to, type, look }, at) => (
            <p key={at} className="wrap-anywhere">
              {type
                ? t("chats.asked.becomesNew", {
                    column,
                    property: newInWords({ name: to, type, look }),
                  })
                : t("chats.asked.becomes", { column, property: to })}
            </p>
          ))}
          {asked.sameBy && <p>{sameInWords(asked.sameBy)}</p>}
          {asked.misfits && (
            <p>
              {t(asked.misfits === "empty" ? "chats.asked.misfitsEmpty" : "chats.asked.misfitsOut")}
            </p>
          )}
        </>,
      ];
    }
  }
}

/** "A row is there already when Day and Amount are the same" */
const sameInWords = (columns: readonly string[]): string =>
  columns.length === 0
    ? t("chats.asked.allNew")
    : t("chats.asked.same", { columns: listed(columns), count: columns.length });

/** A picture or a file it would add, in words: it isn't Loom's yet, so there is nothing to show. */
function Placed({ alt, src }: ComponentProps<"img">) {
  return <span className="text-muted-foreground">{pictureInWords(alt, src)}</span>;
}

/** What it shows, and the name of the file. A picture without a caption has only that. */
function pictureInWords(caption = "", source = ""): string {
  const from = attachmentNameFrom(source) ?? source;
  return [...new Set([caption, from])].filter(Boolean).join(", ");
}

/** A passage as Claude wrote it, but for its pictures. */
function withPicturesInWords(passage: string): string {
  const lines = linesIn(passage);
  for (const { at, indent, caption, source } of pictureLinesIn(lines)) {
    lines[at] = `${indent}${pictureInWords(caption, source)}`;
  }
  return lines.join("\n");
}

type Given = NonNullable<LoomToolInput<"change_database">["add"]>[number];
type GivenChoice = NonNullable<
  NonNullable<LoomToolInput<"change_database">["change"]>[number]["choices"]
>[number];

/** "Wood (Choice: Oak, Ash)"; of a Status what each counts as, and what it makes of the rows. */
function newInWords({
  name,
  type,
  choices = [],
  statuses = {},
  single,
  hidden,
  ...given
}: Given): string {
  if (type === "status") {
    const parts = statusParts.flatMap((part) =>
      statuses[part]?.length ? [`${partName(part)}: ${statuses[part].join(", ")}`] : [],
    );
    return [t("chats.asked.status", { name }), ...parts].join("; ");
  }
  const values = choices.map((each) =>
    typeof each === "string"
      ? each
      : `${each.name} (${optionColourName(each.colour).toLowerCase()})`,
  );
  const about = `${typeName(type)}${values.length > 0 ? `: ${values.join(", ")}` : ""}`;
  return `${name} (${[about, ...(single ? [t("chats.asked.atMostOne")] : []), ...lookInWords(given), ...(hidden ? [t("chats.asked.hiddenOnPages")] : [])].join(", ")})`;
}

/** "Change Length to Number. 12 values would be empty; the old ones go to the Trash." */
function typeInWords(property: string, type: PropertyType, emptying = 0): string {
  const change = t("chats.asked.type", { property, type: typeName(type) });
  return emptying > 0 ? `${change}. ${t("chats.asked.loses", { count: emptying })}` : change;
}

/** "shown as Euro", "with 2 decimals", "with a bar up to 100%" */
const lookInWords = ({
  look,
  decimals,
  bar,
  prefix,
}: Pick<Given, "look" | "decimals" | "bar" | "prefix"> | PlainLook) => [
  ...(prefix === undefined
    ? []
    : [
        prefix
          ? t("chats.asked.prefix", { id: valueInWords({ type: "id", prefix }, 12) })
          : t("chats.asked.noPrefix"),
      ]),
  ...(look === undefined
    ? []
    : [
        t("chats.asked.shownAs", {
          look: look === null ? t("chats.asked.plainNumber") : lookName(look),
        }),
      ]),
  ...(decimals === undefined
    ? []
    : [
        decimals === null
          ? t("chats.asked.decimalsAsNeeded")
          : decimals === 0
            ? t("chats.asked.noDecimals")
            : t("chats.asked.decimals", { count: decimals }),
      ]),
  ...(bar === undefined
    ? []
    : [
        bar === null
          ? t("chats.asked.noBar")
          : t("chats.asked.bar", {
              top: valueInWords({ type: "number", look: look ?? undefined }, bar),
            }),
      ]),
];
type PlainLook = {
  look?: NumberLook | null | undefined;
  decimals?: number | null | undefined;
  bar?: number | null | undefined;
  prefix?: string | null | undefined;
};

/** What a Page is called that Claude names by its address. */
const useTitleOf = (address: string): string =>
  usePageTitle(pageIdFrom(address)) ?? t("chats.asked.notThere");

/** "From the Template “Bug”", "Every new row: from no Template" */
function FromTemplate({ every = false, from }: { every?: boolean; from: string | null }) {
  const template = useTitleOf(from ?? "");
  const which = every ? "everyFrom" : "from";
  return (
    <p>{from === null ? t(`chats.asked.${which}None`) : t(`chats.asked.${which}`, { template })}</p>
  );
}

/** " only from People" */
function OnlyFrom({ database }: { database: string }) {
  const title = useTitleOf(database);
  return t("chats.asked.onlyFrom", { database: title });
}

/** "rename Oak to Old oak, put it under Done" */
function choiceInWords({ choice, name, part, colour, before, delete: goes }: GivenChoice): string {
  if (goes) return t("chats.asked.choice.delete", { choice: choice ?? "" });
  return [
    ...(choice === undefined
      ? [t("chats.asked.choice.add", { name: name ?? "" })]
      : name === undefined
        ? []
        : [t("chats.asked.choice.rename", { from: choice, to: name })]),
    ...(part === undefined
      ? []
      : [
          choice === undefined
            ? t("chats.asked.choice.itUnder", { part: partName(part) })
            : t("chats.asked.choice.under", { choice, part: partName(part) }),
        ]),
    ...(colour === undefined ? [] : colourInWords(choice, colour)),
    ...(before === undefined ? [] : [placeInWords(choice, before)]),
  ].join(", ");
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

type GivenView = NonNullable<LoomToolInput<"change_database">["views"]>[number];

/** What is asked of one View, a line for each thing: "“Open”: rows where State is not any under Done". */
function viewInWords(asked: GivenView): string[] {
  const { view: was, name, before, match, filters, sorts, shown, widths } = asked;
  const { layout, columnsFrom, folded, on, under, wrapped } = asked;
  if (asked.delete) return [t("chats.asked.view.delete", { view: was ?? "" })];
  const view = name ?? was ?? "";
  const lines: (string | false | undefined)[] = [
    was === undefined
      ? t("chats.asked.view.add", { view })
      : name !== undefined && t("chats.asked.view.rename", { from: was, to: name }),
    before === null && t("chats.asked.view.last", { view }),
    typeof before === "string" && t("chats.asked.view.before", { view, before }),
    layout && t(`chats.asked.view.layouts.${layout}`, { view }),
    columnsFrom && t("chats.asked.view.columnsFrom", { view, property: columnsFrom }),
    on && t("chats.asked.view.daysFrom", { view, property: on }),
    typeof under === "string" && t("chats.asked.view.subItems", { view, property: under }),
    under === null && t("chats.asked.view.noSubItems", { view }),
    folded &&
      (folded.length === 0
        ? t("chats.asked.view.noneFolded", { view })
        : t("chats.asked.view.folded", {
            view,
            columns: folded.map((each) => each ?? t("chats.asked.view.withoutValue")).join(", "),
          })),
    filters
      ? filters.length === 0
        ? t("chats.asked.view.everyRow", { view })
        : t("chats.asked.view.rowsWhere", {
            view,
            conditions: filterInWords<GivenCondition>(
              { match: match ?? "all", filters },
              conditionInWords,
            ),
          })
      : match && t(`chats.asked.view.${match}`, { view }),
    sorts &&
      (sorts.length === 0
        ? t("chats.asked.view.byHand", { view })
        : t("chats.asked.view.sorted", {
            view,
            properties: sorts
              .map(({ property, down }) =>
                down ? t("chats.asked.view.otherWay", { property }) : property,
              )
              .join(t("databases.holds.next")),
          })),
    shown &&
      t("chats.asked.view.shows", {
        view,
        names: [t("chats.asked.view.theTitle"), ...shown].join(", "),
      }),
    widths && t("chats.asked.view.widths", { view, names: Object.keys(widths).join(", ") }),
    wrapped &&
      (wrapped.length === 0
        ? t("chats.asked.view.noneWrapped", { view })
        : t("chats.asked.view.wrapped", { view, names: wrapped.join(", ") })),
  ];
  return lines.filter((line) => typeof line === "string");
}

type GivenCondition = Exclude<NonNullable<GivenView["filters"]>[number], { filters: unknown }>;
const conditionInWords = ({
  property,
  test,
  value,
  part,
  number,
  words,
  day,
}: GivenCondition): string =>
  [
    property,
    testInWords(test),
    part ? t("databases.anyUnder", { part: partName(part) }) : value,
    number === undefined ? undefined : inFigures(number),
    words === undefined ? undefined : t("common.quoted", { title: words }),
    day === undefined ? undefined : dayInWords(day),
  ]
    .filter(Boolean)
    .join(" ");

/** A row's values as Claude gives them, by Property. */
function Values({ values = {} }: { values?: LoomToolInput<"edit">["edits"][number]["values"] }) {
  return Object.entries(values).map(([property, value]) => (
    <p key={property} className="wrap-anywhere">
      {property}:{" "}
      {value === null || [value].flat().join("") === ""
        ? t("chats.asked.empty")
        : [value].flat().join(", ")}
    </p>
  ));
}

function Named({ page, children }: { page: string; children?: ReactNode }) {
  const title = usePageTitle(pageIdFrom(page)) ?? capitalized(t("chats.asked.notThere"));
  return (
    <p className="font-medium text-strong">
      {title}
      {children}
    </p>
  );
}

/** A place as Claude names it: a Page by its address, or in words. */
function Where({ word, place }: { word: "in" | "into" | "before" | "after"; place: string }) {
  const title = usePageTitle(pageIdFrom(place));
  return (
    <span className="font-normal">
      {" "}
      {title === undefined && (word === "in" || word === "into") && isOwnPlace(place)
        ? t(`chats.asked.${word}${places[place]}`)
        : t(`chats.asked.${word}`, { place: title ?? place })}
    </span>
  );
}
const places = { project: "Project", workspace: "Workspace" } as const;
const isOwnPlace = (place: string): place is keyof typeof places => Object.hasOwn(places, place);
