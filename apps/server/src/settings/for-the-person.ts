// The server writes for the person and for Claude: a new row's title, an export or why
// something was refused here, a tool's answer there. For Claude it is always English, with
// numbers and dates Loom's own way, so what is for the person is written within this.

import { defaultSettings, settings, type Settings } from "@loom/contract";
import { speaking, writingLike } from "@loom/language";
import type { Reader } from "../databases/database-table.ts";

/** What `write` gives in the person's language, with numbers and dates as they have them. */
export function forThePerson<Given>(
  db: Reader,
  write: () => Given extends PromiseLike<unknown> ? never : Given,
): Given {
  const [language, formats] = [chosen(db, "language"), chosen(db, "formats")];
  return speaking<Given>(language, () => writingLike(formats, write) as never);
}

function chosen<Key extends "language" | "formats">(db: Reader, key: Key): Settings[Key] {
  const kept = db.get<{ value: string }>("SELECT value FROM settings WHERE key = ?", key);
  const read = kept && settings.shape[key].safeParse(JSON.parse(kept.value));
  return (read?.success ? read.data : defaultSettings[key]) as Settings[Key];
}
