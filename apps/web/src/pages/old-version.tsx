// A Version in the Page's place: the Page as it stood, with what that Version
// added and removed marked, and the way back to it on top.

import { pageTitle, type OpenedVersion, type Page, type PageCover } from "@loom/contract";
import { t } from "@loom/language";
import { markedChanges, pageFormat, readPage, type MarkedDoc } from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Database, FileText, X } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { flushSync } from "react-dom";
import { SetupThen } from "../databases/setup-then.tsx";
import { ValuesThen } from "../databases/values-then.tsx";
import { CoverSample, CoverStrip } from "./cover-strip.tsx";
import { withReason } from "../failure.ts";
import { Note } from "../shell/note.tsx";
import { staysAsWide } from "../shell/held-page.ts";
import { useWideScreen } from "../shell/use-wide-screen.ts";
import { useNow } from "../workspaces/workspace-age.ts";
import { backToList, closeHistory } from "./history-place.ts";
import { versionQuery, versionsQuery } from "./history-query.ts";
import { PageOfTextContext } from "./linked.ts";
import { ChangedLooks } from "./look-words.tsx";
import { MarkedText, MarkedWords } from "./marked-text.tsx";
import { PickedIcon } from "./page-icon.tsx";
import { InItsLook } from "./page-look.tsx";
import { pageWidest, pageWidth } from "./page-width.ts";
import { ReloadNote } from "./reload-note.tsx";
import { StaysPut } from "./stays-put.tsx";
import { AskToRestore, useRestoring } from "./restore-version.tsx";
import { TextOf } from "./text-of.ts";
import { versionInWords } from "./version-words.ts";

export function OldVersion({ page, versionId }: { page: Page; versionId: number }) {
  const router = useRouter();
  const { data: version, error } = useQuery(versionQuery(page, versionId));
  const region = useRef<HTMLElement>(null);
  // The list of Versions is beside it then.
  const wide = useWideScreen();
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
      aria-label={t("pages.history.oldVersion")}
      className="below-notice h-full scroll-room-0 overflow-auto outline-none"
    >
      <StaysPut besides={wide} widest={pageWidest(page)}>
        <Bar page={page} version={version} />
        {error ? (
          <Note>{withReason(t("pages.history.loadVersionFailed"), error)}</Note>
        ) : !version ? (
          <Note busy>{t("pages.history.loadingVersion")}</Note>
        ) : version.format !== pageFormat ? (
          <div className="mx-auto max-w-200 px-4 pt-4 sm:px-14">
            <ReloadNote>{t("pages.history.outdated")}</ReloadNote>
          </div>
        ) : (
          <PageOfTextContext value={page.id}>
            <TextOf value={page.id}>
              <AsItStood key={version.id} page={page} version={version} />
            </TextOf>
          </PageOfTextContext>
        )}
      </StaysPut>
    </section>
  );
}

/** On a phone the bar's words start where those of the button below do. */
const wordsInset = "pl-2 max-md:pl-2.75 max-md:touch:pl-3.75";

function Bar({ page, version }: { page: Page; version: OpenedVersion | undefined }) {
  const router = useRouter();
  const wide = useWideScreen();
  const now = useNow();
  const newest = useQuery(versionsQuery(page)).data?.[0]?.id;
  const isNow = version?.id === newest;
  const toNow = () => (wide ? backToList(router, page) : closeHistory(router, page));
  const restoring = useRestoring(page, version, toNow);
  const asks = restoring.asks.length > 0;
  const button = useRef<HTMLButtonElement>(null);
  return (
    // In sight while the Version is scrolled sideways, as far as that shows.
    <div
      {...staysAsWide}
      className="sticky top-0 left-0 z-10 w-[calc(100cqw-var(--scrollbar)-var(--held))] bg-background px-3 pt-1 pb-2"
    >
      <div className="flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-muted px-1.5 py-1">
        <p
          className={cn(
            // On a phone long words wrap beside its Close, which stays at the right.
            "mr-auto min-w-0 text-row font-medium text-strong max-md:flex-1 max-md:basis-0 max-md:py-1",
            wordsInset,
          )}
        >
          {version && versionInWords(version, now)}
          {isNow && version && (
            <span className="font-normal text-muted-foreground">
              {t("pages.history.asItIsNow")}
            </span>
          )}
        </p>
        {!wide && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("pages.history.backToNow")}
            onClick={toNow}
          >
            <X />
          </Button>
        )}
        <div className="flex flex-wrap items-center gap-1 max-md:w-full">
          {!wide && (
            <Button variant="ghost" size="sm" onClick={() => backToList(router, page)}>
              {t("pages.history.all")}
            </Button>
          )}
          {wide && (
            <Button variant="ghost" size="sm" onClick={toNow}>
              {t("pages.history.backToNow")}
            </Button>
          )}
          {version && !isNow && version.format === pageFormat && (
            <Button
              size="sm"
              ref={button}
              disabled={restoring.waiting || asks}
              onClick={restoring.restore}
            >
              {t("pages.history.restore")}
            </Button>
          )}
        </div>
      </div>
      {asks && (
        <div className="mt-2 text-row">
          <AskToRestore
            asks={restoring.asks}
            waiting={restoring.waiting}
            goOn={restoring.goOn}
            inset="px-1.5 py-2.5"
            wordsInset={cn("pr-2", wordsInset)}
            cancel={() => {
              flushSync(restoring.cancel);
              button.current?.focus();
            }}
          />
        </div>
      )}
    </div>
  );
}

/** The icon, the title and the text, or how a Database was set up and what a row held, with what the Version changed in them. */
function AsItStood({ page, version }: { page: Page; version: OpenedVersion }) {
  const { content, before, did } = version;
  const text = useMemo((): MarkedDoc => {
    const doc = readPage(content.doc);
    return before ? markedChanges(readPage(before.doc), doc) : { doc, marks: [] };
  }, [content, before]);
  const cover = content.style?.cover;
  return (
    <InItsLook style={content.style}>
      {cover && (
        <div className="page-cover relative">
          <CoverStrip cover={cover} />
        </div>
      )}
      <article
        className={cn(
          "mx-auto flex w-full flex-col gap-4 px-4 pt-4 sm:px-14",
          // A Database's Version is its setup in words and two small tables.
          pageWidth({ wide: page.wide, database: false }),
        )}
      >
        {before && <ChangedCover was={before.style?.cover} is={cover} />}
        {before && <ChangedLooks was={before.style} is={content.style} />}
        <IconThen
          was={(before ?? content).icon ?? null}
          is={content.icon ?? null}
          database={!!content.setup}
        />
        <h1 className="page-title font-page text-page-title wrap-break-word text-strong">
          {!content.title && !before?.title && (
            <span className="text-muted-foreground">{t("common.untitled")}</span>
          )}
          <MarkedWords was={before?.title ?? content.title} is={content.title} />
        </h1>
        <ValuesThen version={version} />
        {content.setup ? (
          <SetupThen
            databaseId={page.id}
            name={pageTitle(content)}
            did={did}
            setup={content.setup}
            before={before?.setup}
          />
        ) : (
          <MarkedText text={text} />
        )}
      </article>
    </InItsLook>
  );
}

/** What the Version did to the cover. How it is by then stands over this. */
function ChangedCover({ was, is }: { was: PageCover | undefined; is: PageCover | undefined }) {
  if (JSON.stringify(was) === JSON.stringify(is)) return null;
  return (
    <p className="flex flex-wrap items-center gap-2 text-row text-muted-foreground">
      {!was ? t("pages.cover.came") : is ? t("pages.cover.was") : t("pages.cover.went")}
      {was && (
        <del className="page-change">
          <CoverSample cover={was} />
        </del>
      )}
    </p>
  );
}

/** As large as over the Page itself (page-head-icon.tsx), a plain sign while there was none. */
export function IconThen({
  was,
  is,
  database,
}: {
  was: string | null;
  is: string | null;
  database: boolean;
}) {
  const Sign = database ? Database : FileText;
  const place = "flex size-15 items-center justify-center rounded-lg";
  if (was === is) {
    return (
      <p className={cn("-ml-2 text-page-icon text-muted-foreground", place)}>
        {is === null ? (
          <Sign aria-hidden className="size-11 stroke-1" />
        ) : (
          <PickedIcon icon={is} className="size-11" />
        )}
      </p>
    );
  }
  return (
    <p className="-ml-2 flex text-page-icon">
      {was && (
        <del className={cn("page-change", place)}>
          <PickedIcon icon={was} className="size-11" />
        </del>
      )}
      {is && (
        <ins className={cn("page-change", place)}>
          <PickedIcon icon={is} className="size-11" />
        </ins>
      )}
    </p>
  );
}
