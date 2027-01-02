// What a turn did to Pages, in the chat: a row for each Page in the turn's summary,
// and what changed in it, folded open there or under the line of the call. It is
// what the call reported then, whatever has become of the Page since.

import { Filled, slot, slots } from "../filled.tsx";
import { type Page, type PageCover, type StylePart, type ToolPageChange } from "@loom/contract";
import { rowsCounted } from "@loom/databases";
import { listed, t } from "@loom/language";
import {
  markedChanges,
  migratePage,
  pageFormat,
  pageSchema,
  type MarkedDoc,
  type PageDoc,
} from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { Link } from "@tanstack/react-router";
import { use, useMemo, type ReactNode } from "react";
import { FolderPath } from "../files/folder-path.tsx";
import { CoverSample } from "../pages/cover-strip.tsx";
import { ChangedLook, partsOf } from "../pages/look-words.tsx";
import { PageIcon, PickedIcon } from "../pages/page-icon.tsx";
import { PageOfTextContext } from "../pages/linked.ts";
import { usePageTitle } from "../pages/page-link.tsx";
import { MarkedText, MarkedWords } from "../pages/marked-text.tsx";
import { usePages } from "../pages/pages-query.ts";
import { momentInWords } from "../pages/version-words.ts";
import { useProjects } from "../projects/projects-query.ts";
import { pageLink } from "../shell/links.ts";
import { ShowMore } from "../shell/show-more.tsx";
import { entryOfPage, useTrash } from "../trash/trash-query.ts";
import { pagesInside } from "../trash/trash-words.ts";
import { useNow } from "../workspaces/workspace-age.ts";
import { AllProjectsContext } from "./all-projects.tsx";
import { FoldRow } from "./fold-row.tsx";
import { useFold } from "./folds.ts";
import type { ChangedPage } from "./transcript.ts";
import { UndoButton, type UndoneInTurn } from "./turn-undo.tsx";

/** How many rows of a Database show before the rest is asked for. */
const shownRows = 10;

/** A Database, and those of its rows that were changed, where there are several. */
interface ChangedRows {
  id: string;
  title: string;
  /** What was done to the Database itself. */
  itself: ChangedPage | undefined;
  rows: ChangedPage[];
}

/** Pages in their order, with several rows of one Database as one, where the first of them was. */
function groupedByDatabase(pages: readonly ChangedPage[]): (ChangedPage | ChangedRows)[] {
  const groups = new Map<string, ChangedRows>();
  for (const { rowOf } of pages) {
    if (!rowOf || groups.has(rowOf.id)) continue;
    const rows = pages.filter((each) => each.rowOf?.id === rowOf.id);
    const itself = pages.find(({ id }) => id === rowOf.id);
    if (rows.length > 1 || itself) groups.set(rowOf.id, { ...rowOf, itself, rows });
  }
  return [...new Set(pages.map((page) => groups.get(page.rowOf?.id ?? page.id) ?? page))];
}

/**
 * Pages in a list, each folding open to what changed in it, and several rows of a
 * Database together. `fold` names the list in its Transcript. In a turn's summary,
 * `undone` says what became of them by Undo.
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
  return groupedByDatabase(pages).map((each) => {
    const shared = { key: each.id, fold: `${fold} ${each.id}`, undone };
    return "rows" in each ? (
      <ChangedRowsRow {...shared} key={each.id} group={each} />
    ) : (
      <ChangedPageRow {...shared} key={each.id} page={each} />
    );
  });
}

function ChangedRowsRow({
  group,
  fold,
  undone,
}: {
  group: ChangedRows;
  fold: string;
  undone: UndoneInTurn | undefined;
}) {
  const { id, itself, rows } = group;
  const title = usePageTitle(id, group.title) ?? group.title;
  const projectName = useProjectOfPage(id);
  const all = useFold(`${fold} all`);
  const about = itself ? [itself, ...rows] : rows;
  const outcomes = new Set(about.map((page) => undone?.outcomeOf(page)));
  const undo = undone?.undoOf(about);
  const isNew = itself?.changes.some(isMade);
  const became = outcomes.size === 1 ? [...outcomes][0] : undefined;
  return (
    <FoldRow
      icon={<PageSign id={id} database />}
      name={title}
      beside={
        <>
          {projectName !== null && <ProjectName>{projectName}</ProjectName>}
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            {rowsCounted(rows.length)}
          </span>
        </>
      }
      end={
        <Became>
          {became
            ? t(`chats.undo.became.${became}`)
            : isNew && outcomes.has(undefined)
              ? t("shell.new")
              : null}
        </Became>
      }
      fold={useFold(fold)}
    >
      {itself && <Changes page={itself} title={title} />}
      <ul aria-label={t("trash.rowsOf", { database: title })} className="flex w-full flex-col pl-4">
        {(all.open ? rows : rows.slice(0, shownRows)).map((page) => (
          <ChangedPageRow
            key={page.id}
            page={page}
            inGroup
            fold={`${fold} ${page.id}`}
            undone={undone}
          />
        ))}
      </ul>
      <ShowMore
        size="xs"
        className="ml-4"
        more={all.open ? 0 : rows.length - shownRows}
        onShow={all.toggle}
      />
      <WaysOn id={id} isDatabase>
        {undo && <UndoButton undo={undo} about={{ title }} />}
      </WaysOn>
    </FoldRow>
  );
}

function ChangedPageRow({
  page,
  inGroup = false,
  fold,
  undone,
}: {
  page: ChangedPage;
  /** It stands under its Database. */
  inGroup?: boolean;
  fold: string;
  undone: UndoneInTurn | undefined;
}) {
  const { id, title: then, rowOf, changes } = page;
  const title = usePageTitle(id, then) ?? then;
  const was = (type: ToolPageChange["type"]) => changes.some((change) => change.type === type);
  const projectName = useProjectOfPage(id);
  /** The Database a row is in, for one that was neither made nor moved. */
  const within = rowOf ? [projectName, rowOf.title].filter(Boolean).join(between) : null;
  const outcome = undone?.outcomeOf(page);
  const undo = undone?.undoOf([page]);
  const went = changes.findLast(({ type }) => type === "deleted" || type === "restored");
  const deleted = went?.type === "deleted" && (!outcome || outcome === "deletedForGood");
  const became = outcome
    ? t(`chats.undo.became.${outcome}`)
    : deleted
      ? t("trash.deleted")
      : changes.some(isMade)
        ? t("shell.new")
        : was("moved")
          ? t("chats.changed.moved")
          : was("restored")
            ? t("trash.restored")
            : null;
  return (
    <FoldRow
      icon={<PageSign id={id} />}
      name={title}
      deleted={deleted}
      beside={
        <WhereItIs
          place={inGroup || outcome ? null : (placeOf(changes) ?? within)}
          projectName={inGroup ? null : projectName}
        />
      }
      end={<Became>{became}</Became>}
      fold={useFold(fold)}
    >
      <PageChanges id={id} title={title} changes={changes} inGroup={inGroup}>
        {undo && <UndoButton undo={undo} about={{ title }} />}
      </PageChanges>
    </FoldRow>
  );
}

const between = " › ";

/** The Project's name, whole wherever it fits. */
const ProjectName = ({ children }: { children: string }) => (
  <span className="max-w-1/2 shrink-0 truncate text-xs text-muted-foreground">{children}</span>
);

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
      <ProjectName>{project}</ProjectName>
      <FolderPath path={inside.length > 0 ? `› ${inside.join(between)}` : ""} className={way} />
    </>
  );
}

/** A Page as it is now, or as it went into the Trash. */
function usePageOrTrashed(id: string): Page | undefined {
  const pages = usePages();
  const trash = useTrash();
  return [...(pages ?? []), ...(entryOfPage(trash, id)?.pages ?? [])].find(
    (each) => each.id === id,
  );
}

/** In a chat across all Projects, the name of the one a Page is in now, or was in when it was deleted. */
function useProjectOfPage(id: string): string | null {
  const across = use(AllProjectsContext);
  const page = usePageOrTrashed(id);
  const projects = useProjects();
  if (!across) return null;
  return projects?.find((project) => project.id === page?.projectId)?.name ?? null;
}

/** What became of it, at its row's end. */
const Became = ({ children }: { children: string | null }) =>
  children && <span className="shrink-0 text-xs text-muted-foreground">{children}</span>;

/** A Page's icon or sign, as it is now or as it went into the Trash. */
export function PageSign({ id, database = false }: { id: string; database?: boolean }) {
  const page = usePageOrTrashed(id);
  return (
    <PageIcon icon={page?.icon ?? null} database={page?.database ?? database} block={page?.block} />
  );
}

/** Whether the Page is there since then: made by itself, or of a file. */
const isMade = (change: ToolPageChange): boolean =>
  change.type === "created" || (change.type === "imported" && change.in !== undefined);

/** Where the turn put it, if it did. */
function placeOf(changes: readonly ToolPageChange[]): string | null {
  const put = changes.findLast((change) => isMade(change) || change.type === "moved");
  if (put?.type === "created" || put?.type === "imported") return put.in ?? null;
  return put?.type === "moved" ? put.to : null;
}

/** All that was done to one Page, one after the other, and the way to it. */
export function PageChanges({
  children,
  inGroup = false,
  ...page
}: ChangedPage & {
  /** It stands under its Database, so where it was made is said. */
  inGroup?: boolean;
  /** What else can be done, beside the way to it. */
  children?: ReactNode;
}) {
  const isDatabase = page.changes.some(
    (change) =>
      change.type === "setup" ||
      change.type === "imported" ||
      (change.type === "created" && change.properties),
  );
  return (
    <>
      <Changes page={page} title={page.title} inGroup={inGroup} />
      <WaysOn id={page.id} isDatabase={isDatabase}>
        {children}
      </WaysOn>
    </>
  );
}

const Changes = ({
  page: { id, changes },
  title,
  inGroup = false,
}: {
  page: ChangedPage;
  title: string;
  inGroup?: boolean;
}) => (
  <div className="flex w-full flex-col items-start gap-2 px-2">
    <PageOfTextContext value={id}>
      {changes.map((change, at) => (
        <PageChange key={at} change={change} title={title} inGroup={inGroup} />
      ))}
    </PageOfTextContext>
  </div>
);

const WaysOn = ({
  id,
  isDatabase = false,
  children,
}: {
  id: string;
  isDatabase?: boolean;
  children: ReactNode;
}) => (
  <div className="flex flex-wrap items-center pt-1">
    <Button variant="ghost" size="xs" asChild>
      <Link {...pageLink({ id })}>
        {t(isDatabase ? "chats.changed.openDatabase" : "chats.changed.openPage")}
      </Link>
    </Button>
    {children}
  </div>
);

type Blocks = PageDoc[];
const quiet = "text-row wrap-anywhere text-muted-foreground";
const Inked = ({ children }: { children: ReactNode }) => (
  <span className="text-foreground">{children}</span>
);

function PageChange({
  change,
  title,
  inGroup,
}: {
  change: ToolPageChange;
  title: string;
  inGroup: boolean;
}) {
  switch (change.type) {
    case "moved":
      return (
        <>
          <p className={quiet}>
            <Filled
              text={t("chats.changed.fromTo", { from: slots[0], to: slots[1] })}
              parts={[<Inked key="from">{change.from}</Inked>, <Inked key="to">{change.to}</Inked>]}
            />
          </p>
          {change.left && (
            <p className={quiet}>
              <Filled text={t("chats.changed.withoutValues", { names: slot })}>
                <Inked>{listed(change.left)}</Inked>
              </Filled>
            </p>
          )}
        </>
      );
    case "deleted":
      return (
        <p className={quiet}>
          {change.along > 0
            ? t("chats.changed.trashedWith", { inside: pagesInside(change.along) })
            : t("chats.changed.trashed")}
        </p>
      );
    case "restored":
      return <Restored {...change} />;
    case "created":
      return (
        <>
          {!inGroup && (
            <p className={quiet}>
              <Filled text={t("chats.changed.in", { place: slot })}>
                <Inked>{change.in}</Inked>
              </Filled>
            </p>
          )}
          {change.block && <p className={quiet}>{t("blocks.aBlock")}</p>}
          {change.template && <p className={quiet}>{t("chats.changed.aTemplate")}</p>}
          {change.copyOf !== undefined && (
            <p className={quiet}>
              <Filled text={t("chats.changed.copyOf", { title: slot })}>
                <Inked>{t("common.quoted", { title: change.copyOf })}</Inked>
              </Filled>
            </p>
          )}
          {change.from !== undefined && (
            <p className={quiet}>
              <Filled text={t("chats.changed.fromTemplate", { template: slot })}>
                <Inked>{t("common.quoted", { title: change.from })}</Inked>
              </Filled>
            </p>
          )}
          {change.cover && <ChangedCover was={null} is={change.cover} />}
          {partsOf(change.style).map((is) => (
            <ChangedLook key={is.part} is={is} />
          ))}
          {change.properties && change.properties.length > 0 && (
            <p className={quiet}>
              <Filled text={t("chats.changed.properties", { names: slot })}>
                <Inked>{change.properties.map(({ name }) => name).join(", ")}</Inked>
              </Filled>
            </p>
          )}
          {change.values && change.values.length > 0 && (
            <Values of={title}>
              {change.values.map(({ property, value }) => (
                <p key={property} className={quiet}>
                  {property}: <span className="text-foreground">{value}</span>
                </p>
              ))}
            </Values>
          )}
          {saysSomething(change.text) && (
            <Said label={t("chats.changed.said", { title })}>
              <Passage before={[]} after={change.text} format={change.format} marked={false} />
              {change.cut && <p className={quiet}>{t("chats.changed.goesOn")}</p>}
            </Said>
          )}
        </>
      );
    case "imported":
      return <Imported {...change} inGroup={inGroup} />;
    case "setup":
      return (
        <ul aria-label={t("chats.changed.setup", { title })}>
          {change.did.map((words, at) => (
            <li key={at} className={cn(quiet, "text-foreground")}>
              {words}
            </li>
          ))}
        </ul>
      );
    case "edited":
      return (
        <>
          {change.values && change.values.length > 0 && (
            <Values of={title}>
              {change.values.map(({ property, from, to }) => (
                <p key={property} className={quiet}>
                  {property}:{" "}
                  <span className="text-foreground">
                    {from && <del className="page-change">{from}</del>}{" "}
                    {to && <ins className="page-change">{to}</ins>}
                  </span>
                </p>
              ))}
            </Values>
          )}
          {change.wide !== undefined && (
            <p className={quiet}>{t(`chats.changed.${change.wide ? "wide" : "notWide"}`)}</p>
          )}
          {(change.title ||
            change.icon ||
            change.cover ||
            change.style ||
            change.passages.length > 0) && (
            <Said label={t("chats.changed.what", { title })}>
              {change.title && (
                <p className="text-chat wrap-anywhere text-strong">
                  <span className="text-muted-foreground">{t("chats.changed.title")} </span>
                  <MarkedWords was={change.title.from} is={change.title.to} />
                </p>
              )}
              {change.icon && <ChangedIcon was={change.icon.from} is={change.icon.to} />}
              {change.cover && <ChangedCover was={change.cover.from} is={change.cover.to} />}
              {change.style?.map((edit) => (
                <ChangedLook
                  key={edit.part}
                  was={{ part: edit.part, to: edit.before } as StylePart}
                  is={edit}
                />
              ))}
              {change.passages.map((passage, at) => (
                <Passage key={at} {...passage} format={change.format} />
              ))}
            </Said>
          )}
        </>
      );
  }
}

function Restored({ along, at }: Extract<ToolPageChange, { type: "restored" }>) {
  const now = useNow();
  return (
    <p className={quiet}>
      {at !== undefined
        ? t("chats.changed.toVersion", { when: momentInWords(at, now) })
        : along > 0
          ? t("chats.changed.untrashedWith", { inside: pagesInside(along) })
          : t("chats.changed.untrashed")}
    </p>
  );
}

/** What came of a CSV file, and what of it didn't. */
function Imported({
  file,
  rows,
  there,
  emptied,
  leftOut,
  properties,
  in: place,
  inGroup,
}: Extract<ToolPageChange, { type: "imported" }> & { inGroup: boolean }) {
  return (
    <>
      {place !== undefined && !inGroup && (
        <p className={quiet}>
          <Filled text={t("chats.changed.in", { place: slot })}>
            <Inked>{place}</Inked>
          </Filled>
        </p>
      )}
      <p className={quiet}>
        <Filled
          text={t("chats.changed.imported", { rows: slots[0], file: slots[1] })}
          parts={[<Inked key="rows">{rowsCounted(rows)}</Inked>, <Inked key="file">{file}</Inked>]}
        />
      </p>
      {properties.length > 0 && (
        <p className={quiet}>
          <Filled text={t("chats.changed.newProperties", { names: slot })}>
            <Inked>{properties.map(({ name }) => name).join(", ")}</Inked>
          </Filled>
        </p>
      )}
      {there > 0 && (
        <p className={quiet}>{t("chats.changed.there", { rows: rowsCounted(there) })}</p>
      )}
      {leftOut > 0 && (
        <p className={quiet}>{t("chats.changed.leftOut", { rows: rowsCounted(leftOut) })}</p>
      )}
      {emptied > 0 && (
        <p className={quiet}>
          {t("chats.changed.emptied", { values: t("databases.values", { count: emptied }) })}
        </p>
      )}
    </>
  );
}

/** What a row holds, a line for each Property. */
const Values = ({ of: row, children }: { of: string; children: ReactNode }) => (
  <div role="group" aria-label={t("chats.changed.values", { row })}>
    {children}
  </div>
);

/** A Database has no text, and a row often none. */
const saysSomething = (text: Blocks) =>
  text.some(({ type, content }) => type !== "paragraph" || content?.length);

/** The words of a change, on a sheet of their own. It scrolls by itself, so the keyboard has to reach it. */
function Said({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="flex max-h-96 w-full max-w-208 flex-col gap-3 overflow-y-auto rounded-lg bg-sidebar px-5 py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </div>
  );
}

function ChangedIcon({ was, is }: { was: string | null; is: string | null }) {
  return (
    <p className="text-chat">
      <span className="text-muted-foreground">{t("chats.changed.icon")} </span>
      {was && (
        <del className="page-change">
          <PickedIcon icon={was} className="inline size-4 align-text-bottom" />
        </del>
      )}
      {is && (
        <ins className="page-change">
          <PickedIcon icon={is} className="inline size-4 align-text-bottom" />
        </ins>
      )}
    </p>
  );
}

function ChangedCover({ was, is }: { was: PageCover | null; is: PageCover | null }) {
  return (
    <p className="flex flex-wrap items-center gap-2 text-row">
      <span className="text-muted-foreground">{t("chats.changed.cover")}</span>
      {was && (
        <del className="page-change">
          <CoverSample cover={was} />
        </del>
      )}
      {is && <CoverSample cover={is} />}
      {!is && <span>{t("chats.changed.noCover")}</span>}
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
  if (!text) return <p className={quiet}>{t("chats.changed.newer")}</p>;
  return <MarkedText text={text} label={t("chats.changed.passage")} isCompact />;
}
