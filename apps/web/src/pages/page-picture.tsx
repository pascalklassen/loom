// A Page as it is drawn for a picture of it: as the person has it open, with its buttons and
// without the controls that are hidden there, and of tabs all of them (EachTab in may-draw.tsx).
// Nobody presses anything in it. The window that takes the picture is picture-main.tsx's.

import { databaseOf, pageTitle, type Page } from "@loom/contract";
import { t } from "@loom/language";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import type { Node } from "@tiptap/pm/model";
import { EditorContent, useEditor } from "@tiptap/react";
import { useState } from "react";
import { DatabaseRows } from "../databases/database-rows.tsx";
import { RowProperties } from "../databases/row-properties.tsx";
import { CoverStrip } from "./cover-strip.tsx";
import { drawnBlocks } from "./editor-extensions.ts";
import { Folds } from "./folds.ts";
import { PageOfTextContext } from "./linked.ts";
import { pagesLinked } from "./linked-pages.ts";
import { MayDraw, NotForThisChat } from "./may-draw.tsx";
import { IconThen } from "./old-version.tsx";
import { InItsLook } from "./page-look.tsx";
import { pageWidth } from "./page-width.ts";
import { usePages } from "./pages-query.ts";
import { LockedText, TextOf } from "./text-of.ts";

export function PagePicture({
  page,
  doc,
  mayDraw,
}: {
  page: Page;
  /** Its text; a Database has none. */
  doc: Node;
  /** What the chat that asked sees all of, by their Pages. */
  mayDraw: ReadonlySet<string>;
}) {
  const home = databaseOf(usePages() ?? [], page);
  const cover = page.style?.cover;
  return (
    <MayDraw value={mayDraw}>
      <InItsLook style={page.style}>
        {cover && (
          <div className="page-cover relative">
            <CoverStrip cover={cover} />
          </div>
        )}
        <article
          className={cn(
            "mx-auto flex w-full flex-col gap-4 px-4 pb-10 sm:px-14",
            cover ? "pt-4" : "pt-6 sm:pt-10",
            pageWidth(page),
          )}
        >
          <div
            className={cn("flex flex-col gap-4", cover && page.icon !== null && "relative -mt-12")}
          >
            <IconThen was={page.icon} is={page.icon} database={page.database} />
            <h1 className="page-title font-page text-page-title wrap-break-word text-strong">
              {pageTitle(page)}
            </h1>
          </div>
          {home && mayDraw.has(home.id) && <RowProperties page={page} />}
          {!page.database ? (
            <PageOfTextContext value={page.id}>
              <TextOf value={page.id}>
                <LockedText value={page.locked === true}>
                  <Text pageId={page.id} doc={doc} isLocked={page.locked === true} />
                </LockedText>
              </TextOf>
            </PageOfTextContext>
          ) : mayDraw.has(page.id) ? (
            <DatabaseRows page={page} viewId={undefined} mayAdd startsAtNew={false} />
          ) : (
            <NotForThisChat />
          )}
        </article>
      </InItsLook>
    </MayDraw>
  );
}

/**
 * Its blocks as the editor draws them where they can be written in, since some have buttons only
 * there. What folds is open, so that the picture has all of it.
 */
function Text({ pageId, doc, isLocked }: { pageId: string; doc: Node; isLocked: boolean }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [extensions] = useState(() => [
    ...drawnBlocks(pagesLinked(queryClient, router, pageId)),
    Folds,
  ]);
  const editor = useEditor({
    extensions,
    content: doc.toJSON(),
    editable: !isLocked,
    editorProps: {
      attributes: {
        class: "page-text",
        role: "document",
        "aria-label": t("pages.text"),
        spellcheck: "false",
      },
    },
  });
  return <EditorContent editor={editor} className="w-full min-w-0" />;
}
