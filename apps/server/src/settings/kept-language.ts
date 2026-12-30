// The person's language beside the database: what Loom says when it can't open that, such as
// that it is damaged, and what the desktop app says before a server runs.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { defaultSettings, language, languageFile, type Settings } from "@loom/contract";
import { speaking } from "@loom/language";
import { writeFileAtomic } from "../atomic-file.ts";

/** The language noted in the data folder, or Loom's first one. */
export function keptLanguage(dataDir: string): Settings["language"] {
  try {
    return language.parse(readFileSync(join(dataDir, languageFile), "utf8").trim());
  } catch {
    return defaultSettings.language;
  }
}

/** Notes it for the next start. */
export async function keepLanguage(dataDir: string, now: Settings["language"]): Promise<void> {
  if (keptLanguage(dataDir) === now) return;
  await writeFileAtomic(join(dataDir, languageFile), `${now}\n`);
}

/** What `say` gives in the language noted in the data folder. */
export const inKeptLanguage = (dataDir: string, say: () => string): string =>
  speaking(keptLanguage(dataDir), say);
