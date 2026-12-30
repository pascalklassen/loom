// The server writes numbers and dates for the person and for Claude: a new row's title and an
// export here, a tool's answer there. For Claude they are always written Loom's own way, so
// what is for the person is written within this.

import { defaultSettings, formats } from "@loom/contract";
import { writingLike } from "@loom/language";
import type { Reader } from "../databases/database-table.ts";

/** What `write` gives, with numbers and dates as the person has them, read and written. */
export function forThePerson<Given>(
  db: Reader,
  write: () => Given extends PromiseLike<unknown> ? never : Given,
): Given {
  return writingLike(chosenFormats(db), write);
}

function chosenFormats(db: Reader) {
  const kept = db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'formats'");
  const read = kept && formats.safeParse(JSON.parse(kept.value));
  return read?.success ? read.data : defaultSettings.formats;
}
