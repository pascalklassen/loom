// A Page as it goes on paper: its cover, its icon, its title, its Properties and its text or its
// rows, without Loom around it and with nothing to press. It is drawn beside the Page that
// shows, as wide as a sheet and out of sight, so what measures itself, a table or a chart,
// has a sheet's width; on paper it is all there is (packages/ui/src/styles/print.css).

import { databaseOf, pageTitle, type Page, type PageStyle } from "@loom/contract";
import { propertiesOf, type Failure } from "@loom/databases";
import { t } from "@loom/language";
import { toast } from "@loom/ui/components/sonner";
import { useShownTheme } from "@loom/ui/lib/document-theme";
import { pageLook, type PageLook } from "@loom/ui/lib/page-look";
import type { Node } from "@tiptap/pm/model";
import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { BlockOnItsPage } from "../blocks/block-on-its-page.tsx";
import { useDatabase, useToday } from "../databases/database-query.ts";
import { DatabaseRows } from "../databases/database-rows.tsx";
import { OnlyToRead } from "../databases/only-to-read.ts";
import { OnPaper } from "../databases/shown-rows.ts";
import { RowValue } from "../databases/values/row-value.tsx";
import { sayWithReason } from "../failure.ts";
import { host } from "../host.ts";
import { CoverStrip } from "../pages/cover-strip.tsx";
import { PageOfTextContext } from "../pages/linked.ts";
import { PickedIcon } from "../pages/page-icon.tsx";
import { BoxesInBoxes, LookAround, lookOn, lookOnPaper, StyleAround } from "../pages/page-look.tsx";
import { MarkedText } from "../pages/marked-text.tsx";
import { usePages } from "../pages/pages-query.ts";
import { TextOf } from "../pages/text-of.ts";
import { usePrinting, type PrintTo } from "./print-store.ts";
import { fitToSheet, untilDrawn } from "./sheet.ts";

interface Printed {
  page: Page;
  /** As typed, also when the server hasn't heard of it yet. */
  title: string;
  icon: string | null;
  /** Its text now; undefined for a Database, which has none. */
  text: () => Node | undefined;
  /** Of a Custom block that shows what it draws. */
  code?: string | null | undefined;
  /** Of a Database: the View that shows. */
  view?: string | undefined;
}

/** Draws nothing until the Page is asked to be printed. */
export function PrintedPage(printed: Printed) {
  const asked = usePrinting((state) => state.asked);
  const to = asked?.pageId === printed.page.id ? asked.to : null;
  // One that is left while it prints is over.
  useEffect(() => () => usePrinting.setState({ asked: null }), []);
  return to && <Sheet {...printed} to={to} />;
}

function Sheet({ page, title, icon, text, code, view, to }: Printed & { to: PrintTo }) {
  const sheet = useRef<HTMLDivElement>(null);
  const id = useId();
  const [doc] = useState(text);
  const name = pageTitle({ title });
  const theme = useShownTheme();
  const look = page.style && pageLook(lookOnPaper(page.style), theme, "light");
  const print = useEffectEvent(async (isOver: () => boolean) => {
    await untilDrawn(sheet.current!);
    if (isOver()) return;
    fitToSheet(sheet.current!);
    // The file has this name in it, and a browser writes it over each sheet.
    const before = document.title;
    document.title = name;
    await (to === "pdf" ? savePdf(name) : toPrinter()).finally(() => (document.title = before));
  });
  useEffect(() => {
    let isOver = false;
    print(() => isOver)
      .catch((error: unknown) => sayWithReason(t("print.failed"), error))
      .finally(() => {
        if (!isOver) usePrinting.setState({ asked: null });
      });
    return () => {
      isOver = true;
    };
  }, []);
  return createPortal(
    <div ref={sheet} data-print-sheet="" aria-hidden inert {...lookOn(look, id)}>
      <BoxesInBoxes look={look} id={id} />
      <InItsLookOnPaper look={look} style={page.style}>
        <OnlyToRead value={true}>
          <article className="flex flex-col gap-4">
            {page.style?.cover && (
              <div className="overflow-hidden rounded-lg">
                <CoverStrip cover={page.style.cover} />
              </div>
            )}
            {icon && (
              <p className="text-page-icon">
                <PickedIcon icon={icon} className="size-11" />
              </p>
            )}
            <h1 className="page-title font-page text-page-title wrap-break-word text-strong">
              {name}
            </h1>
            <Properties row={page} />
            {page.database ? (
              <DatabaseRows page={page} viewId={view} mayAdd={false} startsAtNew={false} />
            ) : typeof code === "string" ? (
              <BlockOnItsPage page={page} code={code} showCode={() => {}} />
            ) : (
              doc && (
                <PageOfTextContext value={page.id}>
                  <TextOf value={page.id}>
                    <MarkedText text={{ doc, marks: [] }} />
                  </TextOf>
                </PageOfTextContext>
              )
            )}
          </article>
        </OnlyToRead>
      </InItsLookOnPaper>
    </div>,
    document.body,
  );
}

/** What is around the sheet in Loom may be dark, and tinted. */
const InItsLookOnPaper = ({
  look,
  style,
  children,
}: {
  look: PageLook | undefined;
  style: PageStyle | undefined;
  children: ReactNode;
}) => (
  <OnPaper value={true}>
    <LookAround value={look}>
      <StyleAround value={style}>{children}</StyleAround>
    </LookAround>
  </OnPaper>
);

/** A row's values. One without a value would be a line for nothing, and a hidden one stays hidden. */
export function Properties({ row }: { row: Page }) {
  const home = databaseOf(usePages() ?? [], row);
  return home && <ValuesOf row={row} databaseId={home.id} />;
}

function ValuesOf({ row, databaseId }: { row: Page; databaseId: string }) {
  const database = useDatabase(databaseId);
  const today = useToday();
  if (!database || !today) return <div aria-busy />;
  const values = database.valuesOf(row.id);
  const failureOf = (id: string): Failure | undefined => database.failureOf(row.id, id);
  const shown = propertiesOf(database.setup).filter(
    ({ id, hidden }) => !hidden && (values[id] != null || failureOf(id)),
  );
  if (shown.length === 0) return null;
  return (
    <dl>
      {shown.map((property) => (
        <div key={property.id} className="flex items-center gap-1">
          <dt className="w-32 shrink-0 text-row text-muted-foreground">{property.name}</dt>
          <dd className="min-w-0 flex-1 text-row">
            <RowValue
              row={row}
              property={property}
              value={values[property.id]}
              failure={failureOf(property.id)}
              today={today}
            />
          </dd>
        </div>
      ))}
    </dl>
  );
}

async function savePdf(name: string): Promise<void> {
  const file = await host.pdf!.save(name);
  if (file === null) return;
  toast.success(t("print.saved"), {
    description: <span className="wrap-anywhere">{file}</span>,
    action: { label: t("common.open"), onClick: () => void host.pdf!.open() },
  });
}

async function toPrinter(): Promise<void> {
  if (host.pdf) return host.pdf.print();
  const over = new Promise((done) => window.addEventListener("afterprint", done, { once: true }));
  window.print();
  await over;
  // A phone says so at once and draws its sheets again while its dialog is open. It is
  // over when the person is back at Loom.
  await new Promise((done) => {
    for (const back of ["pointerdown", "pointermove", "keydown"]) {
      window.addEventListener(back, done, { once: true });
    }
  });
}
