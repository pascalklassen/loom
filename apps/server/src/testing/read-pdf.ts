// What a PDF says, sheet by sheet, for tests of what Loom writes into one.

import { readFile } from "node:fs/promises";
import { extractText, getDocumentProxy, getMeta } from "unpdf";

export interface ReadPdf {
  /** The words of each sheet, on one line. */
  sheets: string[];
  title: unknown;
}

export async function readPdf(file: string): Promise<ReadPdf> {
  const pdf = await getDocumentProxy(new Uint8Array(await readFile(file)));
  const { text } = await extractText(pdf);
  const { info } = await getMeta(pdf);
  return {
    sheets: text.map((sheet) => sheet.replaceAll(/\s+/g, " ").trim()),
    title: info["Title"],
  };
}
