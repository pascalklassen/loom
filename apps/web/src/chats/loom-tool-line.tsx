// A call of one of Loom's own tools in the chat: one quiet line that names the
// Page, such as "Read Landing" or "Searched Pages for quay", and a picture or a file
// in it, "Looked at beans.jpg in Garden", or of a message, "Looked at beans.jpg". What a search found, or
// what a call changed, folds open under it.

import {
  attachmentNameFrom,
  counted,
  imageTypeOf,
  loomToolAsked,
  pageIdFrom,
  pageTitle,
  type LoomToolName,
  type ToolPage,
} from "@loom/contract";
import { titleForCsv } from "@loom/databases";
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
import {
  LineFrame,
  Output,
  StateIcon,
  stepOf,
  type ToolRow,
  type ToolWords,
} from "./tool-line.tsx";
import { ChangedPages, PageChanges, PageSign } from "./page-changes.tsx";
import type { ChangedPage } from "./transcript.ts";

const searching: ToolWords = {
  icon: Search,
  asking: "Wants to search Pages for",
  running: "Searching Pages for",
  done: "Searched Pages for",
  failed: "Couldn't search Pages for",
  cutOff: "Was searching Pages for",
};
const listing: ToolWords = {
  icon: Search,
  asking: "Wants to look through the Pages",
  running: "Looking through the Pages",
  done: "Looked through the Pages",
  failed: "Couldn't look through the Pages",
  cutOff: "Was looking through the Pages",
};
const reading: ToolWords = {
  icon: BookOpen,
  asking: "Wants to read",
  running: "Reading",
  done: "Read",
  failed: "Couldn't read",
  cutOff: "Was reading",
};
const looking: ToolWords = {
  icon: Image,
  asking: "Wants to look at",
  running: "Looking at",
  done: "Looked at",
  failed: "Couldn't look at",
  cutOff: "Was looking at",
};

const making: ToolWords = {
  icon: FilePlus2,
  asking: "Wants to make",
  running: "Making",
  done: "Made",
  failed: "Couldn't make",
  cutOff: "Was making",
};
const editing: ToolWords = {
  icon: FilePen,
  asking: "Wants to edit",
  running: "Editing",
  done: "Edited",
  failed: "Couldn't edit",
  cutOff: "Was editing",
};
const moving: ToolWords = {
  icon: FolderInput,
  asking: "Wants to move",
  running: "Moving",
  done: "Moved",
  failed: "Couldn't move",
  cutOff: "Was moving",
};
const deleting: ToolWords = {
  icon: Trash2,
  asking: "Wants to delete",
  running: "Deleting",
  done: "Deleted",
  failed: "Couldn't delete",
  cutOff: "Was deleting",
};

const settingUp: ToolWords = {
  icon: Settings2,
  asking: "Wants to set up",
  running: "Setting up",
  done: "Set up",
  failed: "Couldn't set up",
  cutOff: "Was setting up",
};

const importing: ToolWords = {
  icon: FileInput,
  asking: "Wants to import",
  running: "Importing",
  done: "Imported",
  failed: "Couldn't import",
  cutOff: "Was importing",
};

const trying: ToolWords = {
  icon: FlaskConical,
  asking: "Wants to try out",
  running: "Trying out",
  done: "Tried out",
  failed: "Couldn't try out",
  cutOff: "Was trying out",
};

const wordsFor: { [Name in LoomToolName]: (asked: Asked) => ToolWords } = {
  find: ({ words }) => (words === null ? listing : searching),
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
  attachmentNameFrom(file) ?? file.split(/[\\/]/).findLast(Boolean) ?? "a file";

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
      attachment === undefined ? undefined : (attachmentNameFrom(attachment) ?? "a file");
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
    const file = data ? fileNameOf(data.file) : "a file";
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
  const title = usePageTitle(id, before ?? page?.title) ?? "a Page";
  const home = usePageTitle(rowsOf?.id ?? null, rowsOf?.title);
  const name = "min-w-0 truncate text-foreground";
  // Cut only where folding the line open shows them whole.
  const whole = "min-w-0 wrap-anywhere text-foreground in-data-folded:truncate";
  return (
    <>
      {words !== null && <span className={whole}>“{words}”</span>}
      {steps !== undefined && (
        <span className={name}>{steps > 0 ? `${counted(steps, "step")} on a copy` : "a copy"}</span>
      )}
      {file !== undefined && (
        <span title={file} className={linked ? name : whole}>
          {file}
        </span>
      )}
      {(tool === "find" || file !== undefined) && page && (
        <span className="shrink-0">{tool === "import_csv" ? (looks ? "for" : "into") : "in"}</span>
      )}
      {pages.length > 1 ? (
        <span className={name}>
          {pages.length} {rowsOf ? `rows of ${home}` : "Pages"}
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
      {part > 1 && <span className="shrink-0">part {part}</span>}
    </>
  );
}

export function LoomToolLine({ row, tool }: { row: ToolRow; tool: LoomToolName }) {
  const asked = askedFor(tool, row.input);
  const own = wordsFor[tool](asked);
  const { isError = false, output = "", pages = [] } = row.result ?? {};
  const found = tool === "find" && row.result && !isError ? pages : undefined;
  // An older answer doesn't say how many there are.
  const inAll = row.result?.found ?? pages.length;
  const changed = pages.flatMap(({ change, ...page }) =>
    change ? [{ ...page, changes: [change] }] : [],
  );
  const isNothingNew =
    tool === "import_csv" && !asked.looks && row.result && !isError && changed.length === 0;
  const folds = isError || Boolean(found?.length) || changed.length > 0;
  return (
    <LineFrame
      row={row}
      folds={folds}
      line={
        <>
          <StateIcon row={row} icon={own.icon} said />
          <span className="shrink-0">{own[stepOf(row)]}</span>
          <LoomToolSubject
            tool={tool}
            input={row.input}
            before={tool === "find" ? undefined : pages[0]?.title}
            made={tool === "create" || tool === "import_csv" ? pages[0]?.id : undefined}
            rowsOf={sharedBy(pages)}
            linked
          />
          {isNothingNew && <span className="shrink-0 text-2xs">nothing new</span>}
          {found && (
            <span className="shrink-0 text-2xs">
              {inAll === 0 ? "nothing found" : `${inAll} found`}
            </span>
          )}
        </>
      }
    >
      {isError ? (
        <Output label="Error" text={output} isError />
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
    <ul aria-label="Changed Pages" className="flex w-full flex-col">
      <ChangedPages pages={pages} fold={fold} />
    </ul>
  );
}

/** The Pages a search found, each the way to it; of many, those Claude was given. */
function FoundPages({ pages, inAll }: { pages: readonly ToolPage[]; inAll: number }) {
  return (
    <>
      <ul aria-label="Found Pages" className="flex w-full flex-col pl-6">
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
          Claude was given these {pages.length} of the {inAll}.
        </p>
      )}
    </>
  );
}
