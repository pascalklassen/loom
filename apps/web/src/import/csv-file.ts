// A file the person picked or dropped, read as a table, with what they changed about how it
// is read and where its columns go. What was picked for the last file with these names
// counts until then.

import { maxCsvBytes, type CsvPicks } from "@loom/contract";
import { csvText, readCsv, type CsvTable } from "@loom/databases";

export interface CsvFile {
  name: string;
  text: string;
  /** Its columns as Loom read them by itself, by which its picks are kept. */
  header: string[];
}

/** What to look for in a folder: spreadsheets write all of these. */
export const csvFiles = ".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain";

const megabytes = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;

/** Its text, or in a sentence why it can't come in. */
export async function readFile(file: File): Promise<CsvFile | { trouble: string }> {
  if (file.size > maxCsvBytes) {
    return {
      trouble: `This file has ${megabytes(file.size)}. Loom takes up to ${megabytes(maxCsvBytes)} at once.`,
    };
  }
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return { trouble: "This file can't be read. It may have been moved or deleted." };
  }
  const read = csvText(bytes);
  if ("trouble" in read) return read;
  const { text } = read;
  return { name: file.name, text, header: readCsv(text).names };
}

/** What a Database made of it is called. */
export const titleFor = (fileName: string) =>
  fileName
    .replace(/\.[a-z]+$/i, "")
    .replaceAll(/[_\s]+/g, " ")
    .trim();

/** The picks once a file is read another way: other columns go where Loom thinks. */
export const readOtherwise = (
  { numbers, days, misfits }: CsvPicks,
  how: Pick<CsvPicks, "delimiter" | "namesIn">,
): CsvPicks => ({
  ...how,
  ...(numbers ? { numbers } : {}),
  ...(days ? { days } : {}),
  ...(misfits ? { misfits } : {}),
});

/** A cell of a column that shows what is in it. */
export const exampleOf = ({ rows }: CsvTable, column: number): string =>
  rows.find(({ cells }) => cells[column])?.cells[column] ?? "";
