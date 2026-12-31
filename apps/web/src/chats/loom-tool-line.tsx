// A call of one of Loom's own tools in the chat: one quiet line that names the
// Page, such as "Read Landing" or "Searched Pages for quay", and a picture or a file
// in it, "Looked at beans.jpg in Garden", or of a message, "Looked at beans.jpg". What a search found, or
// what a call changed, folds open under it.

import {
  attachmentNameFrom,
  imageTypeOf,
  loomToolAsked,
  pageIdFrom,
  pageTitle,
  type LoomToolName,
  type ToolPage,
} from "@loom/contract";
import { titleForCsv } from "@loom/databases";
import { t } from "@loom/language";
import { Link } from "@tanstack/react-router";
import {
  BookOpen,
  FileInput,
  FilePen,
  FilePlus2,
  FlaskConical,
  FolderInput,
  Image,
  Search,
  Settings2,
  Trash2,
} from "lucide-react";
import { usePageTitle } from "../pages/page-link.tsx";
import { pageLink } from "../shell/links.ts";
import { useFold } from "./folds.ts";
import { ChangedPages, PageChanges, PageSign } from "./page-changes.tsx";
import type { ToolRow } from "./steps.ts";
import {
  LineFrame,
  Output,
  Said,
  StateIcon,
  type ToolLineProps,
  type ToolWords,
} from "./tool-line.tsx";
import type { ChangedPage } from "./transcript.ts";

const searching: ToolWords = { icon: Search, does: "searchingPages" };
const listing: ToolWords = { icon: Search, does: "listing" };
const reading: ToolWords = { icon: BookOpen, does: "reading" };
const findingPhotos: ToolWords = { icon: Image, does: "findingPhotos" };
const looking: ToolWords = { icon: Image, does: "looking" };
const making: ToolWords = { icon: FilePlus2, does: "making" };
const editing: ToolWords = { icon: FilePen, does: "editing" };
const moving: ToolWords = { icon: FolderInput, does: "moving" };
const deleting: ToolWords = { icon: Trash2, does: "deleting" };
const settingUp: ToolWords = { icon: Settings2, does: "settingUp" };
const importing: ToolWords = { icon: FileInput, does: "importing" };
const trying: ToolWords = { icon: FlaskConical, does: "trying" };

const wordsFor: { [Name in LoomToolName]: (asked: Asked) => ToolWords } = {
  find: ({ words }) => (words === null ? listing : searching),
  find_photos: () => findingPhotos,
  read: ({ file }) => (file && imageTypeOf(file) ? looking : reading),
  create: () => making,
  edit: () => editing,
  move: () => moving,
  delete: () => deleting,
  change_database: () => settingUp,
  // Without its columns it only looks at the file.
  import_csv: ({ looks }) => (looks ? reading : importing),
  try_out: () => trying,
};

/** The Pages a call that changes some names. An agent may send anything, so what doesn't fit is left out. */
const askedToChange: {
  [Name in LoomToolName]?: (input: unknown) => { id: string | null; title?: string }[] | undefined;
} = {
  create: (input) =>
    loomToolAsked("create", input)?.pages.map(({ title }) => ({
      id: null,
      title: pageTitle({ title }),
    })),
  edit: (input) => loomToolAsked("edit", input)?.edits.map(byAddress),
  move: (input) => loomToolAsked("move", input)?.moves.map(byAddress),
  delete: (input) => loomToolAsked("delete", input)?.pages.map((page) => byAddress({ page })),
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

/** What a call asks for. */
interface Asked {
  /** The words to look for. */
  words: string | null;
  pages: { id: string | null; title?: string }[];
  /** The name of the picture or the file in the Page. */
  file?: string | undefined;
  /** It only looks at a file that it could bring in. */
  looks?: boolean;
  /** How many things it does on a copy, to try them out. */
  steps?: number | undefined;
  /** Which part, of the Page or of the file. */
  part: number;
}

function askedFor(tool: LoomToolName, input: Record<string, unknown>): Asked {
  if (tool === "read") {
    const data = loomToolAsked("read", input);
    const { page, attachment, part = 1 } = data ?? {};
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
  const pages = askedToChange[tool]?.(input) ?? [{ id: null }];
  if (tool === "import_csv") {
    const data = loomToolAsked("import_csv", input);
    const file = data ? fileNameOf(data.file) : t("chats.call.aFile");
    return { words: null, pages, file, looks: data?.columns === undefined, part: 1 };
  }
  return { words: null, pages, part: 1 };
}

/** What a call is about: the words looked for or the file, and the Page, or how many there are. */
export function LoomToolSubject({
  tool,
  input,
  before,
  made,
  rowsOf,
  linked = false,
}: {
  tool: LoomToolName;
  input: Record<string, unknown>;
  /** What the Page was called then. */
  before?: string | undefined;
  /** The Page a call made, which it couldn't name yet. */
  made?: string | undefined;
  /** The Database that all of them are rows of. */
  rowsOf?: ToolPage["rowOf"];
  /** As the chat's one line, in which the Page's name leads to it and a long name is cut. */
  linked?: boolean;
}) {
  const { words, pages, file, looks, steps, part } = askedFor(tool, input);
  const [page] = pages;
  const id = page?.id ?? made ?? null;
  const title = usePageTitle(id, before ?? page?.title) ?? t("chats.call.aPage");
  const home = usePageTitle(rowsOf?.id ?? null, rowsOf?.title);
  const name = "min-w-0 truncate text-foreground";
  // Cut only where folding the line open shows them whole.
  const whole = "min-w-0 wrap-anywhere text-foreground in-data-folded:truncate";
  return (
    <>
      {words !== null && <span className={whole}>{t("common.quoted", { title: words })}</span>}
      {steps !== undefined && (
        <span className={name}>
          {steps > 0 ? t("chats.call.steps", { count: steps }) : t("chats.call.aCopy")}
        </span>
      )}
      {file !== undefined && (
        <span title={file} className={linked ? name : whole}>
          {file}
        </span>
      )}
      {(tool === "find" || file !== undefined) && page && (
        <span className="shrink-0">
          {t(`chats.call.${tool === "import_csv" ? (looks ? "for" : "into") : "in"}`)}
        </span>
      )}
      {pages.length > 1 ? (
        <span className={name}>
          {rowsOf
            ? t("chats.call.rows", { number: pages.length, title: home ?? "" })
            : t("chats.call.pages", { number: pages.length })}
        </span>
      ) : linked && id ? (
        <Link
          {...pageLink({ id })}
          className={`${name} rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring touch:py-3`}
        >
          {title}
        </Link>
      ) : (
        page && <span className={name}>{title}</span>
      )}
      {part > 1 && <span className="shrink-0">{t("chats.call.part", { part })}</span>}
    </>
  );
}

type LoomToolLineProps = ToolLineProps & { tool: LoomToolName };

/** What a call found, all of it, and what it changed. */
function cameOf({ result }: ToolRow, tool: LoomToolName) {
  const { isError = false, pages = [] } = result ?? {};
  return {
    isError,
    pages,
    found: tool === "find" && result && !isError ? pages : undefined,
    // An older answer doesn't say how many there are.
    inAll: result?.found ?? pages.length,
    changed: pages.flatMap(({ change, ...page }) =>
      change ? [{ ...page, changes: [change] }] : [],
    ),
  };
}

/** What the line of a call says, without what is behind it. */
export function LoomToolSaid({ row, live, tool }: LoomToolLineProps) {
  const asked = askedFor(tool, row.input);
  const own = wordsFor[tool](asked);
  const { isError, pages, found, inAll, changed } = cameOf(row, tool);
  const isNothingNew =
    tool === "import_csv" && !asked.looks && row.result && !isError && changed.length === 0;
  return (
    <>
      <StateIcon row={row} icon={own.icon} said live={live} />
      <Said row={row} does={own.does}>
        <LoomToolSubject
          tool={tool}
          input={row.input}
          before={tool === "find" ? undefined : pages[0]?.title}
          made={tool === "create" || tool === "import_csv" ? pages[0]?.id : undefined}
          rowsOf={sharedBy(pages)}
          linked
        />
      </Said>
      {isNothingNew && <span className="shrink-0 text-2xs">{t("chats.call.nothingNew")}</span>}
      {found && (
        <span className="shrink-0 text-2xs">
          {inAll === 0 ? t("chats.call.nothingFound") : t("chats.call.found", { number: inAll })}
        </span>
      )}
    </>
  );
}

export function LoomToolLine({ row, live, tool }: LoomToolLineProps) {
  const { isError, found, inAll, changed } = cameOf(row, tool);
  return (
    <LineFrame
      row={row}
      fold={useFold(row.id)}
      folds={isError || Boolean(found?.length) || changed.length > 0}
      line={<LoomToolSaid row={row} live={live} tool={tool} />}
    >
      {isError ? (
        <Output label={t("chats.call.error")} text={row.result?.output ?? ""} isError />
      ) : changed.length > 0 ? (
        <Changed pages={changed} fold={row.id} />
      ) : (
        <FoundPages pages={found ?? []} inAll={inAll} />
      )}
    </LineFrame>
  );
}

/** The Database that every one of these is a row of, if there is one. */
function sharedBy(pages: readonly ToolPage[]): ToolPage["rowOf"] {
  const [first] = pages;
  return pages.every(({ rowOf }) => rowOf && rowOf.id === first?.rowOf?.id)
    ? first?.rowOf
    : undefined;
}

/** What a call changed: of one Page that itself, of several a row for each. */
function Changed({ pages, fold }: { pages: readonly ChangedPage[]; fold: string }) {
  const [only, ...more] = pages;
  if (only && more.length === 0) return <PageChanges {...only} />;
  return (
    <ul aria-label={t("chats.changed.listPages")} className="flex w-full flex-col">
      <ChangedPages pages={pages} fold={fold} />
    </ul>
  );
}

/** The Pages a search found, each the way to it; of many, those Claude was given. */
function FoundPages({ pages, inAll }: { pages: readonly ToolPage[]; inAll: number }) {
  return (
    <>
      <ul aria-label={t("chats.call.foundPages")} className="flex w-full flex-col pl-6">
        {pages.map(({ id, title }) => (
          <li key={id}>
            <Link
              {...pageLink({ id })}
              className="flex min-h-7 max-w-full items-center gap-2 rounded-lg px-1.5 text-row text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
            >
              <PageSign id={id} />
              <span className="truncate">{title}</span>
            </Link>
          </li>
        ))}
      </ul>
      {pages.length < inAll && (
        <p className="pl-7.5 text-row text-muted-foreground">
          {t("chats.call.given", { given: pages.length, all: inAll })}
        </p>
      )}
    </>
  );
}
