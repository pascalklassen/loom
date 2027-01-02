// A Loom file on its way to the server, which alone can read one and says what is in it.

import { arrivedFile, importRoute, type ArrivedFile } from "@loom/contract";
import { t } from "@loom/language";
import type { ImportInto } from "./import-store.ts";

/** Sends the whole file. An error says why it can't be imported. */
async function send(file: File): Promise<ArrivedFile> {
  const response = await fetch(importRoute, { method: "POST", body: file });
  if (!response.ok) throw new Error(await response.text());
  return arrivedFile.parse(await response.json());
}

/** By its name a mutation of its own: stories answer it as they do any call. */
export const arriving = { mutationKey: ["import", "arrive"], mutationFn: send };

/**
 * What to read a file as. Nothing but the server knows a Loom file from any other archive, so
 * that gets each, and says what it isn't.
 */
export function kindOf({ name }: File, into: ImportInto): "loom" | "csv" | { trouble: string } {
  if (/\.(md|markdown)$/i.test(name)) return { trouble: t("imports.markdown") };
  const intoNew = "projects" in into;
  if (intoNew && /\.(csv|tsv|txt)$/i.test(name)) return { trouble: t("imports.csvInSettings") };
  return intoNew || /\.(loom|zip)$/i.test(name) ? "loom" : "csv";
}
