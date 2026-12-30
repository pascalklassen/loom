// What Claude wants to do to Pages, whole, on the card that asks: seen only when a
// rule of the person's own has a tool of Loom's ask first.

import {
  attachmentNameFrom,
  counted,
  imageTypeOf,
  loomToolAsked,
  pageIdFrom,
  pageTitle,
  type LoomToolInput,
  type LoomToolName,
  type NumberLook,
  type PropertyType,
  statusParts,
  type ViewLayout,
} from "@loom/contract";
import { lookName, partName, testInWords, typeName, valueInWords } from "@loom/databases";
import { linesIn, pictureLinesIn } from "@loom/pages";
import type { ComponentProps, ReactNode } from "react";
import { Markdown } from "../code/markdown.tsx";
import { usePageTitle } from "../pages/page-link.tsx";
import { LoomToolSubject } from "./loom-tool-line.tsx";

/** The question over the card. */
export function askingAbout(tool: LoomToolName, input: Record<string, unknown>): string {
  if (tool === "find") return "Look through your Pages?";
  if (tool === "read") {
    const { attachment } = input;
    if (typeof attachment !== "string") return "Read this Page?";
    const isPicture = imageTypeOf(attachmentNameFrom(attachment) ?? "") !== null;
    return isPicture ? "Look at this picture?" : "Read this file?";
  }
  if (tool === "change_database") return "Set up this Database?";
  if (tool === "try_out") {
    return input["steps"] ? "Try this out on a copy?" : "Try out this Database?";
  }
  if (tool === "import_csv") {
    return Array.isArray(input["columns"]) ? "Import this file?" : "Read this file?";
  }
  const [pages] = Object.values(input);
  const many = Array.isArray(pages) && pages.length > 1;
  return `${does[tool]} ${many ? `these ${pages.length} Pages` : "this Page"}?`;
}
type OnlyLooks = "find" | "read" | "try_out";
const changesNothing = (tool: LoomToolName): tool is OnlyLooks =>
  tool === "find" || tool === "read" || tool === "try_out";
const does = { create: "Make", edit: "Edit", move: "Move", delete: "Delete" } as const;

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
      aria-label="Pages"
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

/** A piece for each Page; null for a call that doesn't fit, which will be refused. */
function wanted(tool: Exclude<LoomToolName, OnlyLooks>, input: unknown): ReactNode[] | null {
  const read = <Name extends LoomToolName>(name: Name) => loomToolAsked(name, input);
  switch (tool) {
    case "create":
      return (
        read("create")?.pages.map(
          ({ title, icon, text, in: where, database, values, from, template }) => (
            <>
              <p className="font-medium text-strong">
                {icon} {pageTitle({ title })}
                {where !== undefined && <Where word="in" place={where} />}
              </p>
              {template && <p>A Template</p>}
              {from !== undefined && <FromTemplate from={from} />}
              {database && (
                <p>{["A Database", ...database.properties.map(({ name }) => name)].join(", ")}</p>
              )}
              <Values values={values} />
              {text && <Markdown text={text} components={{ img: Placed }} />}
            </>
          ),
        ) ?? null
      );
    case "edit":
      return (
        read("edit")?.edits.map(({ page, title, icon, values, passages = [] }) => (
          <>
            <Named page={page} />
            {title !== undefined && <p>New title: {title}</p>}
            {icon !== undefined && (
              <p>{icon === null ? "Without its icon" : `New icon: ${icon}`}</p>
            )}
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
              {`Add ${newInWords(property)}`}
              {property.linksTo !== undefined && <OnlyFrom database={property.linksTo} />}
            </p>
          ))}
          {asked.change?.flatMap(({ property, choices = [], ...to }, at) =>
            [
              ...(to.delete ? [`Delete ${property}, into the Trash`] : []),
              ...(to.name === undefined ? [] : [`Rename ${property} to ${to.name}`]),
              ...(to.type === undefined ? [] : [typeInWords(property, to.type, to.emptying)]),
              ...(to.linksTo === undefined
                ? []
                : [
                    to.linksTo === null ? (
                      `${property}: link to any Page`
                    ) : (
                      <>
                        {property}: link to Pages
                        <OnlyFrom database={to.linksTo} />
                      </>
                    ),
                  ]),
              ...(to.single === undefined
                ? []
                : [`${property}: link to ${to.single ? "one Page at most" : "several Pages"}`]),
              ...lookInWords(to).map((words) => `${property}: ${words}`),
              ...(to.hidden === undefined
                ? []
                : [`${to.hidden ? "Hide" : "Show"} ${property} on the pages of rows`]),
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
          <p className="wrap-anywhere">
            <LoomToolSubject tool="import_csv" input={asked} />
          </p>
          {asked.in !== undefined && (
            <p>
              A new Database <Where word="in" place={asked.in} />
            </p>
          )}
          {asked.columns.map(({ column, to, type, look }, at) => (
            <p key={at} className="wrap-anywhere">
              {column} becomes{" "}
              {type ? `a new Property, ${newInWords({ name: to, type, look })}` : to}
            </p>
          ))}
          {asked.sameBy && <p>{sameInWords(asked.sameBy)}</p>}
          {asked.misfits && (
            <p>
              {asked.misfits === "empty"
                ? "Values that don't fit are left empty"
                : "Rows with a value that doesn't fit are left out"}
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
    ? "Every line is a new row"
    : `A row is there already when ${listed.format(columns)} ${columns.length === 1 ? "is" : "are"} the same`;
const listed = new Intl.ListFormat("en-GB");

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
    return [`${name} (Status), so every row is a Task`, ...parts].join("; ");
  }
  const about = `${typeName(type)}${choices.length > 0 ? `: ${choices.join(", ")}` : ""}`;
  return `${name} (${[about, ...(single ? ["one at most"] : []), ...lookInWords(given), ...(hidden ? ["hidden on the pages of rows"] : [])].join(", ")})`;
}

/** "Change Length to Number. 12 values would be empty; the old ones go to the Trash." */
function typeInWords(property: string, type: PropertyType, emptying = 0): string {
  const loses = `Up to ${counted(emptying, "value")} would be empty; the old ones go to the Trash.`;
  return `Change ${property} to ${typeName(type)}${emptying > 0 ? `. ${loses}` : ""}`;
}

/** "shown as Euro", "with 2 decimals", "with a bar up to 100%" */
const lookInWords = ({
  look,
  decimals,
  bar,
}: Pick<Given, "look" | "decimals" | "bar"> | PlainLook) => [
  ...(look === undefined ? [] : [`shown as ${look === null ? "a plain number" : lookName(look)}`]),
  ...(decimals === undefined
    ? []
    : [
        `with ${decimals === null ? "decimals as needed" : decimals === 0 ? "no decimals" : counted(decimals, "decimal")}`,
      ]),
  ...(bar === undefined
    ? []
    : [
        bar === null
          ? "without a bar"
          : `with a bar up to ${valueInWords({ type: "number", look: look ?? undefined }, bar)}`,
      ]),
];
type PlainLook = {
  look?: NumberLook | null | undefined;
  decimals?: number | null | undefined;
  bar?: number | null | undefined;
};

/** "From the Template “Bug”", "Every new row: from no Template" */
function FromTemplate({ every = false, from }: { every?: boolean; from: string | null }) {
  const title = usePageTitle(pageIdFrom(from ?? ""), "a Page that isn't there");
  const words = from === null ? "no Template" : `the Template “${title}”`;
  return <p>{every ? `Every new row: from ${words}` : `From ${words}`}</p>;
}

/** " only from People" */
function OnlyFrom({ database }: { database: string }) {
  return ` only from ${usePageTitle(pageIdFrom(database), "a Page that isn't there")}`;
}

/** "rename Oak to Old oak, put it under Done" */
function choiceInWords({ choice, name, part, before, delete: goes }: GivenChoice): string {
  if (goes) return `delete ${choice}`;
  return [
    ...(choice === undefined
      ? [`add ${name}`]
      : name === undefined
        ? []
        : [`rename ${choice} to ${name}`]),
    ...(part === undefined ? [] : [`put ${choice ?? "it"} under ${partName(part)}`]),
    ...(before === undefined
      ? []
      : [`put ${choice ?? "it"} ${before === null ? "last" : `before ${before}`}`]),
  ].join(", ");
}

type GivenView = NonNullable<LoomToolInput<"change_database">["views"]>[number];

/** What is asked of one View, a line for each thing: "“Open”: rows where State is not any under Done". */
function viewInWords(asked: GivenView): string[] {
  const { view, name, before, match, filters, sorts, shown, widths } = asked;
  const { layout, columnsFrom, folded, on } = asked;
  if (asked.delete) return [`Delete the View “${view}”`];
  const called = `“${name ?? view}”`;
  return [
    ...(view === undefined
      ? [`Add the View ${called}`]
      : name === undefined
        ? []
        : [`Rename the View “${view}” to ${called}`]),
    ...(before === undefined
      ? []
      : [`Put ${called} ${before === null ? "last" : `before “${before}”`}`]),
    ...(layout ? [`Make ${called} ${asLayout(layout)}`] : []),
    ...(columnsFrom ? [`${called}: columns from ${columnsFrom}`] : []),
    ...(on ? [`${called}: days from ${on}`] : []),
    ...(folded
      ? [
          folded.length === 0
            ? `${called}: no column folded`
            : `${called}: folded ${folded.map((each) => each ?? "rows without a value").join(", ")}`,
        ]
      : []),
    ...(filters
      ? [
          filters.length === 0
            ? `${called}: every row`
            : `${called}: rows where ${filters.map(conditionInWords).join(match === "any" ? " or " : " and ")}`,
        ]
      : match
        ? [
            `${called}: rows where ${match} of its conditions ${match === "any" ? "is" : "are"} true`,
          ]
        : []),
    ...(sorts
      ? [
          sorts.length === 0
            ? `${called}: in the order by hand`
            : `${called}: sorted by ${sorts.map(({ property, down }) => `${property}${down ? " (the other way around)" : ""}`).join(", then ")}`,
        ]
      : []),
    ...(shown ? [`${called}: shows ${["the title", ...shown].join(", ")}`] : []),
    ...(widths ? [`${called}: how wide ${Object.keys(widths).join(", ")} is`] : []),
  ];
}

const conditionInWords = ({
  property,
  test,
  value,
  part,
}: NonNullable<GivenView["filters"]>[number]): string =>
  [property, testInWords(test), part ? `any under ${partName(part)}` : value]
    .filter(Boolean)
    .join(" ");

/** A row's values as Claude gives them, by Property. */
function Values({ values = {} }: { values?: LoomToolInput<"edit">["edits"][number]["values"] }) {
  return Object.entries(values).map(([property, value]) => (
    <p key={property} className="wrap-anywhere">
      {property}:{" "}
      {value === null || [value].flat().join("") === "" ? "empty" : [value].flat().join(", ")}
    </p>
  ));
}

function Named({ page, children }: { page: string; children?: ReactNode }) {
  const title = usePageTitle(pageIdFrom(page), "A Page that isn't there");
  return (
    <p className="font-medium text-strong">
      {title}
      {children}
    </p>
  );
}

/** A place as Claude names it: a Page by its address, or in words. */
function Where({ word, place }: { word: string; place: string }) {
  const title = usePageTitle(pageIdFrom(place));
  const words =
    place === "project" ? "the Project" : place === "workspace" ? "the Workspace" : place;
  return (
    <span className="font-normal">
      {" "}
      {word} {title ?? words}
    </span>
  );
}

/** What a View becomes: "a table", but "figures". */
const asLayout = (layout: ViewLayout): string => (layout === "figures" ? layout : `a ${layout}`);
