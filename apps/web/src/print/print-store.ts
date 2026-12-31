// "Print…" and "Save as PDF…" of a Page: which one is on its way to paper. The Page itself
// draws its sheet (printed-page.tsx), so it is always the one that shows.

import type { Page } from "@loom/contract";
import { t } from "@loom/language";
import { create } from "zustand";
import { host } from "../host.ts";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";

/** To the system's print dialog, or into a file, which only the desktop app writes by itself. */
export type PrintTo = "printer" | "pdf";

interface Printing {
  /** What is asked for; a new object each time, so that the same Page can be printed again. */
  asked: { pageId: string; to: PrintTo } | null;
}

export const usePrinting = create<Printing>()(() => ({ asked: null }));

/** Prints the Page that shows. While one is on its way, another has to wait for it. */
export function printPage(pageId: string, to: PrintTo): void {
  if (usePrinting.getState().asked) return;
  usePrinting.setState({ asked: { pageId, to } });
}

/** A browser's print dialog has "Save as PDF" in it; the desktop app's is the system's, which may not. */
export const printItems = ({ id }: Page, keys: string | null): TreeMenuItem[] =>
  host.pdf
    ? [
        { label: t("print.menu"), keys, run: () => printPage(id, "printer") },
        { label: t("print.asPdf"), run: () => printPage(id, "pdf") },
      ]
    : [{ label: t("print.orPdf"), keys, run: () => printPage(id, "printer") }];
