// A call of one of Loom's own tools in the chat: one quiet line that names the
// Page, such as "Read Landing" or "Searched Pages for quay". What a search found
// folds open under it.

import { loomToolInputs, pageIdFrom, type LoomToolName, type ToolPage } from "@loom/contract";
import { Link } from "@tanstack/react-router";
import { BookOpen, Search } from "lucide-react";
import { PageIcon } from "../pages/page-icon.tsx";
import { usePageTitle } from "../pages/page-link.tsx";
import { usePages } from "../pages/pages-query.ts";
import { pageLink } from "../shell/links.ts";
import {
  LineFrame,
  Output,
  StateIcon,
  stepOf,
  type ToolRow,
  type ToolWords,
} from "./tool-line.tsx";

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

/** What a call asks for. An agent may send anything, so what doesn't fit is left out. */
function askedFor(tool: LoomToolName, input: Record<string, unknown>) {
  if (tool === "read") {
    const { data } = loomToolInputs.read.safeParse(input);
    return { words: null, pageId: pageIdFrom(data?.page ?? ""), part: data?.part ?? 1 };
  }
  const { data } = loomToolInputs.find.safeParse(input);
  return { words: data?.words?.trim() || null, pageId: pageIdFrom(data?.in ?? ""), part: 1 };
}

const wordsFor: { [Name in LoomToolName]: (words: string | null) => ToolWords } = {
  find: (words) => (words === null ? listing : searching),
  read: () => reading,
};

/** What a call is about: the words looked for, and the Page. */
export function LoomToolSubject({
  tool,
  input,
  before,
  linked = false,
}: {
  tool: LoomToolName;
  input: Record<string, unknown>;
  /** What the Page was called then. */
  before?: string | undefined;
  /** The Page's name leads to it. Not inside a button. */
  linked?: boolean;
}) {
  const { words, pageId, part } = askedFor(tool, input);
  const title = usePageTitle(pageId, before) ?? "a Page";
  const name = "min-w-0 truncate text-foreground";
  return (
    <>
      {words !== null && <span className={name}>“{words}”</span>}
      {tool === "find" && pageId !== null && <span className="shrink-0">in</span>}
      {(tool === "read" || pageId !== null) &&
        (linked && pageId !== null ? (
          <Link
            {...pageLink({ id: pageId })}
            className={`${name} rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring touch:py-3`}
          >
            {title}
          </Link>
        ) : (
          <span className={name}>{title}</span>
        ))}
      {part > 1 && <span className="shrink-0">part {part}</span>}
    </>
  );
}

export function LoomToolLine({ row, tool }: { row: ToolRow; tool: LoomToolName }) {
  const { words } = askedFor(tool, row.input);
  const own = wordsFor[tool](words);
  const { isError = false, output = "", pages } = row.result ?? {};
  const found = tool === "find" && !isError ? pages : undefined;
  const folds = isError || Boolean(found?.length);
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
            before={tool === "read" ? pages?.[0]?.title : undefined}
            linked={!folds}
          />
          {found && (
            <span className="shrink-0 text-2xs">
              {found.length === 0 ? "nothing found" : `${found.length} found`}
            </span>
          )}
        </>
      }
    >
      {isError ? (
        <Output label="Error" text={output} isError />
      ) : (
        <FoundPages pages={found ?? []} />
      )}
    </LineFrame>
  );
}

/** The Pages a search found, each the way to it. */
function FoundPages({ pages }: { pages: readonly ToolPage[] }) {
  const known = usePages();
  return (
    <ul aria-label="Found Pages" className="flex w-full flex-col pl-6">
      {pages.map(({ id, title }) => (
        <li key={id}>
          <Link
            {...pageLink({ id })}
            className="flex min-h-7 max-w-full items-center gap-2 rounded-lg px-1.5 text-row text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
          >
            <PageIcon icon={known?.find((page) => page.id === id)?.icon ?? null} />
            <span className="truncate">{title}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
