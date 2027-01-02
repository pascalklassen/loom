// A call of one of Loom's own tools in the chat: one quiet line that names the
// Page, such as "Read Landing" or "Searched Pages for quay", and a picture or a file
// in it, "Looked at beans.jpg in Garden", or of a message, "Looked at beans.jpg". What a search found, or
// what a call changed, folds open under it.

import { imageTypeOf, type LoomToolName, type ToolPage } from "@loom/contract";
import { t } from "@loom/language";
import { Link } from "@tanstack/react-router";
import {
  ArchiveRestore,
  BookOpen,
  FileCheck2,
  FileInput,
  FilePen,
  FilePlus2,
  FlaskConical,
  FolderInput,
  Image,
  Search,
  Settings2,
  Trash2,
  Undo2,
} from "lucide-react";
import { usePageTitle } from "../pages/page-link.tsx";
import { pageLink } from "../shell/links.ts";
import type { CallSubject } from "./asked-line.ts";
import { useFold } from "./folds.ts";
import { subjectOf } from "./loom-call.ts";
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
const restoring: ToolWords = { icon: ArchiveRestore, does: "restoring" };
const undoing: ToolWords = { icon: Undo2, does: "undoing" };
const listingOthers: ToolWords = { icon: Search, does: "listingOthers" };
const settingUp: ToolWords = { icon: Settings2, does: "settingUp" };
const importing: ToolWords = { icon: FileInput, does: "importing" };
const trying: ToolWords = { icon: FlaskConical, does: "trying" };
const takingOver: ToolWords = { icon: FileCheck2, does: "takingOver" };

const wordsFor: { [Name in LoomToolName]: (subject: CallSubject) => ToolWords } = {
  find: ({ words, file }) =>
    file !== undefined ? listingOthers : words === null ? listing : searching,
  find_photos: () => findingPhotos,
  read: ({ file }) => (file && imageTypeOf(file) ? looking : reading),
  create: () => making,
  edit: () => editing,
  move: () => moving,
  delete: () => deleting,
  restore: ({ pages }) => (pages.length === 0 ? undoing : restoring),
  change_database: () => settingUp,
  // Without its columns it only looks at the file.
  import_csv: ({ looks }) => (looks ? reading : importing),
  try_out: () => trying,
  take_over: () => takingOver,
};

/** What a call is about: the words looked for or the file, and the Page, or how many there are. */
export function LoomToolSubject({
  tool,
  subject,
  before,
  made,
  rowsOf,
  linked = false,
}: {
  tool: LoomToolName;
  subject: CallSubject;
  /** What the Page was called then. */
  before?: string | undefined;
  /** The Page a call made, which it couldn't name yet. */
  made?: string | undefined;
  /** The Database that all of them are rows of. */
  rowsOf?: ToolPage["rowOf"];
  /** As the chat's one line, in which the Page's name leads to it and a long name is cut. */
  linked?: boolean;
}) {
  const { words, pages, file, looks, steps, part } = subject;
  const [page] = pages;
  const id = page?.id ?? made ?? null;
  const title = usePageTitle(id, before ?? page?.title) ?? t("chats.call.aPage");
  const home = usePageTitle(rowsOf?.id ?? null, rowsOf?.title);
  // Cut only where folding the line open shows them whole.
  const whole = "min-w-0 wrap-anywhere text-foreground in-data-folded:truncate";
  // On a card that asks there is nothing to fold open.
  const name = linked ? "min-w-0 truncate text-foreground" : whole;
  return (
    <>
      {words !== null && <span className={whole}>{t("common.quoted", { title: words })}</span>}
      {steps !== undefined && (
        <span className={name}>
          {steps === 0
            ? t("chats.call.aCopy")
            : t(tool === "take_over" ? "chats.call.stepsTaken" : "chats.call.steps", {
                count: steps,
              })}
        </span>
      )}
      {file !== undefined && (
        <span title={file} className={name}>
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
  const subject = subjectOf(tool, row.input);
  const own = wordsFor[tool](subject);
  const { isError, pages, found, inAll, changed } = cameOf(row, tool);
  const isNothingNew =
    tool === "import_csv" && !subject.looks && row.result && !isError && changed.length === 0;
  return (
    <>
      <StateIcon row={row} icon={own.icon} said live={live} />
      <Said row={row} does={own.does}>
        <LoomToolSubject
          tool={tool}
          subject={subject}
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
