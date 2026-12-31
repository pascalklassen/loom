// A Page as it is drawn for a picture of it: the Page alone, in its look, only to read. The
// window that takes the picture is picture-main.tsx's.

import { databaseOf, emojiIn, pageTitle, type Page } from "@loom/contract";
import { cn } from "@loom/ui/lib/class-names";
import type { Node } from "@tiptap/pm/model";
import { DatabaseRows } from "../databases/database-rows.tsx";
import { OnlyToRead } from "../databases/only-to-read.ts";
import { Properties } from "../print/printed-page.tsx";
import { CoverStrip } from "./cover-strip.tsx";
import { PageOfTextContext } from "./linked.ts";
import { MarkedText } from "./marked-text.tsx";
import { MayDraw, NotForThisChat } from "./may-draw.tsx";
import { IconThen } from "./old-version.tsx";
import { InItsLook } from "./page-look.tsx";
import { pageWidth } from "./page-width.ts";
import { usePages } from "./pages-query.ts";
import { TextOf } from "./text-of.ts";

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
      <OnlyToRead value={true}>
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
              className={cn(
                "flex flex-col gap-4",
                cover && emojiIn(page.icon) !== null && "relative -mt-12",
              )}
            >
              <IconThen was={page.icon} is={page.icon} database={page.database} />
              <h1 className="font-page text-page-title wrap-break-word text-strong">
                {pageTitle(page)}
              </h1>
            </div>
            {home && mayDraw.has(home.id) && <Properties row={page} />}
            {!page.database ? (
              <PageOfTextContext value={page.id}>
                <TextOf value={page.id}>
                  <MarkedText text={{ doc, marks: [] }} />
                </TextOf>
              </PageOfTextContext>
            ) : mayDraw.has(page.id) ? (
              <DatabaseRows page={page} viewId={undefined} mayAdd startsAtNew={false} />
            ) : (
              <NotForThisChat />
            )}
          </article>
        </InItsLook>
      </OnlyToRead>
    </MayDraw>
  );
}
