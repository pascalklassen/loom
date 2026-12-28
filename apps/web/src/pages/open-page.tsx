// A Page, open: its title and its text, both typed where they stand and kept
// by themselves. `PageSync` keeps this window's copy the same as the server's;
// what changes elsewhere shows as it happens. Its history opens beside it.

import type { Page, PageSnapshot } from "@loom/contract";
import { PageSync, type StoppedBecause } from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { useProjects } from "../projects/projects-query.ts";
import { Note } from "../shell/note.tsx";
import type { PageSearch } from "../search.ts";
import { Gone } from "../shell/nothing-here.tsx";
import { TopBarEnd } from "../shell/top-bar.tsx";
import { useWideScreen } from "../shell/use-wide-screen.ts";
import { OldVersion } from "./old-version.tsx";
import { PageHistory } from "./page-history.tsx";
import { PageMenu } from "./page-menu.tsx";
import { PageServerContext } from "./page-server.ts";
import { PageText, type PageTextHandle } from "./page-text.tsx";
import { PageTitle } from "./page-title.tsx";
import { usePages } from "./pages-query.ts";
import { WithSide } from "./with-side.tsx";

export function OpenPage({ pageId, history }: { pageId: string } & PageSearch) {
  const projects = useProjects();
  const pages = usePages();
  const page = pages?.find(({ id }) => id === pageId);
  if (!projects || !pages) return <Note busy>Loading the Page…</Note>;
  if (!page || !projects.some(({ id }) => id === page.projectId)) {
    return <Gone note="This Page is no longer in Loom." />;
  }
  return <WithHistory page={page} history={history} />;
}

/** The Page, and once its history is open that beside it, or an old Version over it. */
function WithHistory({ page, history }: { page: Page } & PageSearch) {
  const wide = useWideScreen();
  const version = typeof history === "number" ? history : undefined;
  return (
    <>
      <TopBarEnd corner>
        <PageMenu page={page} historyShows={history !== undefined} />
      </TopBarEnd>
      <WithSide
        over={version !== undefined && <OldVersion key={version} page={page} versionId={version} />}
        // On a phone the list is a step of its own, before the Version.
        side={
          history !== undefined &&
          (wide || !version) && <PageHistory page={page} chosen={version} />
        }
      >
        <Writing page={page} />
      </WithSide>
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

  const toTitle = useCallback(() => {
    const field = titleField.current;
    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
  }, []);

  return (
    <article
      aria-busy={copy === null && stopped === null}
      className="mx-auto flex w-full max-w-200 flex-col gap-4 px-4 pt-6 sm:px-14 sm:pt-10"
    >
      {stopped && <Stopped why={stopped} />}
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
    </article>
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
