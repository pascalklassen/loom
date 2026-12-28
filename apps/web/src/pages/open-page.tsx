// A Page, open: its title and its text, both typed where they stand and kept
// by themselves. `PageSync` keeps this window's copy the same as the server's;
// what changes elsewhere shows as it happens.

import type { Page, PageSnapshot } from "@loom/contract";
import { PageSync, type StoppedBecause } from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { useShownPassage } from "../palette/passage-to-show.ts";
import { useProjects } from "../projects/projects-query.ts";
import { Note } from "../shell/note.tsx";
import { Gone } from "../shell/nothing-here.tsx";
import { TopBarEnd } from "../shell/top-bar.tsx";
import { step } from "../shell/trail.ts";
import { InTheTrash } from "../trash/in-the-trash.tsx";
import { entryOfPage, useTrash } from "../trash/trash-query.ts";
import { PageEnd } from "./page-end.tsx";
import { PageHeadIcon } from "./page-head-icon.tsx";
import { PageMenu, useClosedWorkspaceOf } from "./page-menu.tsx";
import { PageServerContext } from "./page-server.ts";
import { PageText, type PageTextHandle } from "./page-text.tsx";
import { PageTitle } from "./page-title.tsx";
import { movePageTo, usePages, wasJustNamed } from "./pages-query.ts";

export function OpenPage({ pageId }: { pageId: string }) {
  const projects = useProjects();
  const pages = usePages();
  const trash = useTrash();
  const page = pages?.find(({ id }) => id === pageId);
  const [wasOpen, setWasOpen] = useState(false);
  if (page && !wasOpen) setWasOpen(true);
  if (!projects || !pages) return <Note busy>Loading the Page…</Note>;
  if (!page) {
    if (!trash) return <Note busy>Loading the Page…</Note>;
    const entry = entryOfPage(trash, pageId);
    if (entry) return <InTheTrash entry={entry} pageId={pageId} wasOpen={wasOpen} />;
  }
  if (!page || !projects.some(({ id }) => id === page.projectId)) {
    return <Gone note="This Page is no longer in Loom." />;
  }
  return (
    <>
      <TopBarEnd corner>
        <PageMenu page={page} />
      </TopBarEnd>
      <Writing page={page} />
    </>
  );
}

/** This window's copy: again when it had to be taken anew. */
interface Copy {
  sync: PageSync;
  page: PageSnapshot;
  taken: number;
}

function Writing({ page }: { page: Page }) {
  const serverOf = useContext(PageServerContext);
  const [sync, setSync] = useState<PageSync | null>(null);
  const [copy, setCopy] = useState<Copy | null>(null);
  const [title, setTitle] = useState(page.title);
  const [stopped, setStopped] = useState<StoppedBecause | null>(null);
  const titleField = useRef<HTMLTextAreaElement>(null);
  const text = useRef<PageTextHandle>(null);

  useEffect(() => {
    const made = new PageSync(serverOf(page.id), {
      opened: (opened) => {
        setTitle(opened.title);
        setCopy((before) => ({ sync: made, page: opened, taken: (before?.taken ?? 0) + 1 }));
      },
      titled: setTitle,
      stopped: setStopped,
    });
    setSync(made);
    return () => made.close();
  }, [page.id, serverOf]);

  // A new Page starts at its title.
  const isNew = copy?.taken === 1 && copy.page.title === "" && isEmpty(copy.page);
  useEffect(() => {
    if (isNew) titleField.current?.focus();
  }, [isNew]);
  // One made with a name, at its text.
  const opened = copy !== null;
  useEffect(() => {
    if (opened && wasJustNamed(page.id)) text.current?.enter();
  }, [opened, page.id]);

  const article = useRef<HTMLElement>(null);
  const drawn = useCallback(() => article.current?.querySelector(".page-text") ?? null, []);
  useShownPassage(step.page(page.id), opened, drawn);

  const toTitle = useCallback(() => {
    const field = titleField.current;
    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
  }, []);

  return (
    <article
      ref={article}
      aria-busy={copy === null && stopped === null}
      className="mx-auto flex w-full max-w-200 flex-col gap-4 px-4 pt-6 sm:px-14 sm:pt-10"
    >
      {stopped && <Stopped why={stopped} />}
      <InAClosedWorkspace page={page} />
      <PageHeadIcon page={page} />
      <PageTitle
        title={title}
        field={titleField}
        readOnly={stopped !== null}
        onType={(typed) => {
          setTitle(typed);
          sync?.retitle(typed);
        }}
        onLeave={() => text.current?.enter()}
      />
      {copy && (
        <PageText
          key={copy.taken}
          ref={text}
          page={copy.page}
          sync={copy.sync}
          readOnly={stopped !== null}
          onLeave={toTitle}
        />
      )}
      {copy && <PageEnd page={page} />}
    </article>
  );
}

/** A closed Workspace keeps its Pages, but has no row to find them by. */
function InAClosedWorkspace({ page }: { page: Page }) {
  const queryClient = useQueryClient();
  const project = useProjects()?.find(({ id }) => id === page.projectId);
  const workspace = useClosedWorkspaceOf(page);
  if (!workspace || !project) return null;
  const directly = { projectId: project.id, workspaceId: null, parentId: null };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-card p-3">
      <p className="min-w-0 flex-1 basis-56 text-row wrap-anywhere">
        This Page is in “{workspace.title}”, a Workspace that is closed.
      </p>
      <Button
        variant="outline"
        className="max-w-full"
        onClick={() => void movePageTo(queryClient, page.id, { in: directly })}
      >
        <span className="truncate">Move to {project.name}</span>
      </Button>
    </div>
  );
}

/** Whether the Page has only its one empty line. */
function isEmpty({ doc }: PageSnapshot): boolean {
  const blocks = doc["content"] as { type: string; content?: unknown[] }[] | undefined;
  return blocks?.length === 1 && blocks[0]!.type === "paragraph" && !blocks[0]!.content?.length;
}

const whyStopped: Record<StoppedBecause, string> = {
  outdated: "A newer Loom wrote on this Page. Reload to go on.",
  refused:
    "Loom couldn't keep the last words you typed here. Copy them if you need them, then reload.",
};

function Stopped({ why }: { why: StoppedBecause }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-card p-3">
      <p className="min-w-0 flex-1 text-row">{whyStopped[why]}</p>
      <Button variant="outline" onClick={() => location.reload()}>
        Reload
      </Button>
    </div>
  );
}
