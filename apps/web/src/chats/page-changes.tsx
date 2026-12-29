// What a turn did to Pages, in the chat: a row for each Page in the turn's summary,
// and what changed in it, folded open there or under the line of the call. It is
// what the call reported then, whatever has become of the Page since.

import type { ToolPageChange } from "@loom/contract";
import {
  markedChanges,
  migratePage,
  pageFormat,
  pageSchema,
  type MarkedDoc,
  type PageDoc,
} from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import { Link } from "@tanstack/react-router";
import { use, useMemo, type ReactNode } from "react";
import { FolderPath } from "../files/folder-path.tsx";
import { PageIcon } from "../pages/page-icon.tsx";
import { usePageTitle } from "../pages/page-link.tsx";
import { MarkedText, MarkedWords } from "../pages/marked-text.tsx";
import { usePages } from "../pages/pages-query.ts";
import { useProjects } from "../projects/projects-query.ts";
import { pageLink } from "../shell/links.ts";
import { entryOfPage, useTrash } from "../trash/trash-query.ts";
import { pagesInside } from "../trash/trash-words.ts";
import { AllProjectsContext } from "./all-projects.tsx";
import { FoldRow } from "./fold-row.tsx";
import { useFold } from "./folds.ts";
import type { ChangedPage } from "./transcript.ts";
import { UndoButton, type UndoneInTurn } from "./turn-undo.tsx";

/**
 * Pages in a list, each folding open to what changed in it. `fold` names the list in its
 * Transcript. In a turn's summary, `undone` says what became of them by Undo.
 */
export function ChangedPages({
  pages,
  fold,
  undone,
}: {
  pages: readonly ChangedPage[];
  fold: string;
  undone?: UndoneInTurn;
}) {
  return pages.map((page) => (
    <ChangedPageRow key={page.id} page={page} fold={`${fold} ${page.id}`} undone={undone} />
  ));
}

function ChangedPageRow({
  page,
  fold,
  undone,
}: {
  page: ChangedPage;
  fold: string;
  undone: UndoneInTurn | undefined;
}) {
  const { id, title: then, changes } = page;
  const title = usePageTitle(id, then) ?? then;
  const icon = usePages()?.find((each) => each.id === id)?.icon ?? null;
  const was = (type: ToolPageChange["type"]) => changes.some((change) => change.type === type);
  const projectName = useProjectOfPage(id);
  const outcome = undone?.outcomeOf(page);
  const undo = undone?.undoOf(page);
  const deleted = was("deleted") && (!outcome || outcome === "Deleted for good");
  const became =
    outcome ?? (deleted ? "Deleted" : was("created") ? "New" : was("moved") ? "Moved" : null);
  return (
    <FoldRow
      icon={<PageIcon icon={icon} />}
      name={title}
      deleted={deleted}
      beside={<WhereItIs place={outcome ? null : placeOf(changes)} projectName={projectName} />}
      end={became && <span className="shrink-0 text-xs text-muted-foreground">{became}</span>}
      fold={useFold(fold)}
    >
      <PageChanges id={id} title={title} changes={changes}>
        {undo && <UndoButton undo={undo} about={{ words: `in ${title}`, shown: false }} />}
      </PageChanges>
    </FoldRow>
  );
}

const between = " › ";

/**
 * Where a Page is, as far as there is room. Across all Projects its Project stands
 * whole before the way down to it, which is cut.
 */
function WhereItIs({ place, projectName }: { place: string | null; projectName: string | null }) {
  const way = "min-w-0 flex-1 text-xs";
  if (projectName === null) return <FolderPath path={place ?? ""} className={way} />;
  // The place says which Project it was put in, wherever it went since.
  const [project = "", ...inside] = (place ?? projectName).split(between);
  return (
    <>
      <span className="max-w-1/2 shrink-0 truncate text-xs text-muted-foreground">{project}</span>
      <FolderPath path={inside.length > 0 ? `› ${inside.join(between)}` : ""} className={way} />
    </>
  );
}

/** In a chat across all Projects, the name of the one a Page is in now, or was in when it was deleted. */
function useProjectOfPage(id: string): string | null {
  const across = use(AllProjectsContext);
  const pages = usePages();
  const trash = useTrash();
  const projects = useProjects();
  if (!across) return null;
  const page = [...(pages ?? []), ...(entryOfPage(trash, id)?.pages ?? [])].find(
    (each) => each.id === id,
  );
  return projects?.find((project) => project.id === page?.projectId)?.name ?? null;
}

/** Where the turn put it, if it did. */
function placeOf(changes: readonly ToolPageChange[]): string | null {
  const put = changes.findLast(({ type }) => type === "created" || type === "moved");
  if (put?.type === "created") return put.in;
  return put?.type === "moved" ? put.to : null;
}

/** All that was done to one Page, one after the other, and the way to it. */
export function PageChanges({
  id,
  title,
  changes,
  children,
}: Omit<ChangedPage, "changes"> & {
  changes: readonly ToolPageChange[];
  /** What else can be done, beside the way to it. */
  children?: ReactNode;
}) {
  return (
    <div className="flex w-full flex-col items-start gap-2 px-2">
      {changes.map((change, at) => (
        <PageChange key={at} change={change} title={title} />
      ))}
      <div className="-ml-2 flex flex-wrap items-center">
        <Button variant="ghost" size="xs" asChild>
          <Link {...pageLink({ id })}>Open Page</Link>
        </Button>
        {children}
      </div>
    </div>
  );
}

type Blocks = PageDoc[];
const quiet = "text-row wrap-anywhere text-muted-foreground";

function PageChange({ change, title }: { change: ToolPageChange; title: string }) {
  switch (change.type) {
    case "moved":
      return (
        <p className={quiet}>
          From <span className="text-foreground">{change.from}</span> to{" "}
          <span className="text-foreground">{change.to}</span>
        </p>
      );
    case "deleted":
      return (
        <p className={quiet}>
          Went into the Trash{change.along > 0 && `, with ${pagesInside(change.along)}`}.
        </p>
      );
    case "created":
      return (
        <>
          <p className={quiet}>
            In <span className="text-foreground">{change.in}</span>
          </p>
          <Said label={`What ${title} said`}>
            <Passage before={[]} after={change.text} format={change.format} marked={false} />
            {change.cut && <p className={quiet}>It goes on in the Page.</p>}
          </Said>
        </>
      );
    case "edited":
      return (
        <Said label={`What changed in ${title}`}>
          {change.title && (
            <p className="text-chat wrap-anywhere text-strong">
              <span className="text-muted-foreground">Title: </span>
              <MarkedWords was={change.title.from} is={change.title.to} />
            </p>
          )}
          {change.icon && <ChangedIcon was={change.icon.from} is={change.icon.to} />}
          {change.passages.map((passage, at) => (
            <Passage key={at} {...passage} format={change.format} />
          ))}
        </Said>
      );
  }
}

/** The words of a change, on a sheet of their own. It scrolls by itself, so the keyboard has to reach it. */
function Said({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="flex max-h-96 w-full flex-col gap-3 overflow-y-auto rounded-lg bg-sidebar px-5 py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </div>
  );
}

function ChangedIcon({ was, is }: { was: string | null; is: string | null }) {
  return (
    <p className="text-chat">
      <span className="text-muted-foreground">Icon: </span>
      {was && <del className="page-change">{was}</del>}
      {is && <ins className="page-change">{is}</ins>}
    </p>
  );
}

/** Some blocks of a Page, before and after. Kept in an older format, they are brought up to this one. */
function Passage({
  before,
  after,
  format,
  marked = true,
}: {
  before: Blocks;
  after: Blocks;
  format: number;
  marked?: boolean;
}) {
  const text = useMemo((): MarkedDoc | null => {
    if (format > pageFormat) return null;
    const read = (content: Blocks) =>
      pageSchema.nodeFromJSON(migratePage({ type: "doc", content }, format));
    try {
      return marked ? markedChanges(read(before), read(after)) : { doc: read(after), marks: [] };
    } catch {
      return null;
    }
  }, [before, after, format, marked]);
  if (!text) return <p className={quiet}>A newer Loom wrote this. Reload to see it.</p>;
  return <MarkedText text={text} label="Passage" inChat />;
}
