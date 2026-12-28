// A Version in the Page's place: the Page as it stood, with what that Version
// added and removed marked, and the way back to it on top.

import type { OpenedVersion, Page } from "@loom/contract";
import {
  changedWords,
  markedChanges,
  pageFormat,
  readPage,
  type ChangeMark,
  type MarkedDoc,
} from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import { cn } from "@loom/ui/lib/class-names";
import { Extension } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { EditorContent, useEditor } from "@tiptap/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { FileText, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { orpc } from "../rpc/client.ts";
import { Note } from "../shell/note.tsx";
import { useWideScreen } from "../shell/use-wide-screen.ts";
import { useNow } from "../workspaces/workspace-age.ts";
import { drawnBlocks } from "./editor-extensions.ts";
import { backToList, closeHistory } from "./history-place.ts";
import { versionQuery, versionsQuery } from "./history-query.ts";
import { LinkCard } from "./link-card.tsx";
import { pagesAround } from "./linked-pages.ts";
import { ReloadNote } from "./reload-note.tsx";
import { versionInWords } from "./version-words.ts";

export function OldVersion({ page, versionId }: { page: Page; versionId: number }) {
  const router = useRouter();
  const { data: version, error } = useQuery(versionQuery(page, versionId));
  const region = useRef<HTMLElement>(null);
  useEffect(() => {
    // On a phone the list, which had the focus, has made way.
    if (document.activeElement === document.body) region.current?.focus();
    const leave = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      closeHistory(router, page);
    };
    window.addEventListener("keydown", leave);
    return () => window.removeEventListener("keydown", leave);
  }, [router, page]);

  return (
    <section
      ref={region}
      tabIndex={-1}
      aria-label="An old Version"
      className="below-notice h-full overflow-y-auto outline-none"
    >
      <Bar page={page} version={version} />
      {error ? (
        <Note>Couldn't load this Version: {error.message}</Note>
      ) : !version ? (
        <Note busy>Loading the Version…</Note>
      ) : version.format !== pageFormat ? (
        <div className="mx-auto max-w-200 px-4 pt-4 sm:px-14">
          <ReloadNote>A newer Loom wrote on this Page. Reload to see its history.</ReloadNote>
        </div>
      ) : (
        <AsItStood key={version.id} pageId={page.id} version={version} />
      )}
    </section>
  );
}

function Bar({ page, version }: { page: Page; version: OpenedVersion | undefined }) {
  const router = useRouter();
  const wide = useWideScreen();
  const now = useNow();
  const newest = useQuery(versionsQuery(page)).data?.[0]?.id;
  const isNow = version?.id === newest;
  const toNow = () => (wide ? backToList(router, page) : closeHistory(router, page));
  const restore = useMutation(
    orpc.page.restore.mutationOptions({
      onSuccess: toNow,
      onError: (error) => toast.error(`Couldn't restore this Version: ${error.message}`),
    }),
  );
  return (
    <div className="sticky top-0 z-10 bg-background px-3 pt-1 pb-2">
      <div className="flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-muted px-1.5 py-1">
        {/* On a phone its words start where those of the button below do. */}
        <p className="mr-auto min-w-0 pl-2 text-row font-medium text-strong max-md:pl-2.75 max-md:touch:pl-3.75">
          {version && versionInWords(version, now)}
          {isNow && version && (
            <span className="font-normal text-muted-foreground">, as it is now</span>
          )}
        </p>
        {!wide && (
          <Button variant="ghost" size="icon-sm" aria-label="Back to now" onClick={toNow}>
            <X />
          </Button>
        )}
        <div className="flex flex-wrap items-center gap-1 max-md:w-full">
          {!wide && (
            <Button variant="ghost" size="sm" onClick={() => backToList(router, page)}>
              All Versions
            </Button>
          )}
          {wide && (
            <Button variant="ghost" size="sm" onClick={toNow}>
              Back to now
            </Button>
          )}
          {version && !isNow && version.format === pageFormat && (
            <Button
              size="sm"
              disabled={restore.isPending}
              onClick={() => restore.mutate({ pageId: page.id, versionId: version.id })}
            >
              Restore this Version
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** The icon, the title and the text, with what the Version changed in them. */
function AsItStood({
  pageId,
  version: { content, before },
}: {
  pageId: string;
  version: OpenedVersion;
}) {
  const text = useMemo((): MarkedDoc => {
    const doc = readPage(content.doc);
    return before ? markedChanges(readPage(before.doc), doc) : { doc, marks: [] };
  }, [content, before]);
  const title = changedWords(before?.title ?? content.title, content.title);
  return (
    <article className="mx-auto flex w-full max-w-200 flex-col gap-4 px-4 pt-4 sm:px-14">
      <Icon was={(before ?? content).icon ?? null} is={content.icon ?? null} />
      <h1 className="font-page text-page-title wrap-break-word text-strong">
        {title.length === 0 && <span className="text-muted-foreground">Untitled</span>}
        {title.map(({ text: words, kind }, at) => {
          const As = kind === "added" ? "ins" : kind === "removed" ? "del" : "span";
          return (
            <As key={at} className={kind ? "page-change" : undefined}>
              {words}
            </As>
          );
        })}
      </h1>
      <MarkedText pageId={pageId} text={text} />
    </article>
  );
}

/** As large as over the Page itself (page-head-icon.tsx), a plain sign while there was none. */
function Icon({ was, is }: { was: string | null; is: string | null }) {
  const place = "flex size-15 items-center justify-center rounded-lg";
  if (was === is) {
    return (
      <p className={cn("-ml-2 text-page-icon text-muted-foreground", place)}>
        {is ?? <FileText aria-hidden className="size-11 stroke-1" />}
      </p>
    );
  }
  return (
    <p className="-ml-2 flex text-page-icon">
      {was && <del className={cn("page-change", place)}>{was}</del>}
      {is && <ins className={cn("page-change", place)}>{is}</ins>}
    </p>
  );
}

function MarkedText({ pageId, text }: { pageId: string; text: MarkedDoc }) {
  const queryClient = useQueryClient();
  const [extensions] = useState(() => [
    ...drawnBlocks(pagesAround(queryClient, pageId)),
    marking(text.marks),
  ]);
  const editor = useEditor({
    extensions,
    content: text.doc.toJSON(),
    editable: false,
    editorProps: { attributes: { class: "page-text", role: "document", "aria-label": "Text" } },
  });
  const frame = useRef<HTMLDivElement>(null);
  return (
    <div ref={frame} className="relative">
      <EditorContent editor={editor} />
      <LinkCard editor={editor} frame={frame} />
    </div>
  );
}

/** Marks each change; how it looks is page.css's. */
function marking(marks: readonly ChangeMark[]): Extension {
  const decorations = marks.flatMap(({ kind, from, to, block }) => {
    const words = Decoration.inline(from, to, {
      nodeName: kind === "added" ? "ins" : "del",
      class: "page-change",
    });
    return block ? [words, Decoration.node(from, to, { "data-change": kind })] : [words];
  });
  return Extension.create({
    name: "marking",
    addProseMirrorPlugins: () => [
      new Plugin<DecorationSet>({
        state: {
          init: (_config, { doc }) => DecorationSet.create(doc, decorations),
          apply: (tr, set) => set.map(tr.mapping, tr.doc),
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
        },
      }),
    ],
  });
}
