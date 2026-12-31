// A Page on paper: through the system's print dialog, or into a PDF. The page has drawn
// what is to be printed (apps/web/src/print), and its style sheet says the margins.

import { join } from "node:path";
import { t } from "@loom/language";
import { app, dialog, type BrowserWindow, type WebContents } from "electron";
import { writeFileAtomic } from "./atomic-file.ts";
import { pdfFileName, sheetIn } from "./sheets.ts";

/** Done once the dialog is closed, however that went; it fails where there is nothing to print with. */
export function print(contents: WebContents): Promise<void> {
  return new Promise((resolve, reject) => {
    contents.print({ printBackground: true }, (printed, why) => {
      if (printed || /cancel/i.test(why)) resolve();
      else reject(new Error(why));
    });
  });
}

/** Asks where to first. Answers with the file, or null when the person cancelled. */
export async function savePdf(window: BrowserWindow, name: string): Promise<string | null> {
  const { canceled, filePath } = await dialog.showSaveDialog(window, {
    title: t("desktop.savePdf"),
    defaultPath: join(app.getPath("documents"), pdfFileName(name)),
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });
  if (canceled || !filePath) return null;
  const pdf = await window.webContents.printToPDF({
    pageSize: sheetIn(app.getLocaleCountryCode()),
    printBackground: true,
    // Headings for the reader's own list of contents, and for a screen reader.
    generateDocumentOutline: true,
    generateTaggedPDF: true,
  });
  writeFileAtomic(filePath, pdf);
  return filePath;
}
