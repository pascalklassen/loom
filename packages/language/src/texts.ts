// The language Loom speaks: its texts by name, and lists as each language writes them.
// One program speaks one language at a time, the person's. What is written for Claude is
// English whatever that is, so it asks `inEnglish` (docs/adr/0013-texts-by-name-in-two-files.md).

import { createInstance, type TFunction } from "i18next";
import { de } from "./de.ts";
import { en } from "./en.ts";
import type { Differing, None } from "./same-texts.ts";

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "translation";
    resources: { translation: typeof en };
  }
}

export type SameArguments = None<Differing<typeof en, typeof de>>;

export const languages = ["en-US", "de-DE"] as const;
export type Language = (typeof languages)[number];
export const firstLanguage: Language = "en-US";

const texts = createInstance();
void texts.init({
  lng: firstLanguage,
  fallbackLng: false,
  supportedLngs: languages,
  load: "currentOnly",
  resources: { "en-US": { translation: en }, "de-DE": { translation: de } },
  // All are here already, so none waits.
  initAsync: false,
  // React escapes what it shows, and nothing else puts a text into HTML.
  interpolation: { escapeValue: false },
});

/** The language that is spoken now. */
export const spoken = (): Language => texts.language as Language;

/**
 * Speaks this one from now on. What is on the screen keeps its words until it is drawn
 * anew, so a window calls this before its first render.
 */
export function speak(language: Language): void {
  void texts.changeLanguage(language);
}

/**
 * What `say` gives in another language than the one that is spoken: the server speaks the
 * person's in what it sends them. As with `writingLike`, it can't wait for anything.
 */
export function speaking<Given>(
  language: Language,
  say: () => Given extends PromiseLike<unknown> ? never : Given,
): Given {
  const before = spoken();
  if (before === language) return say();
  speak(language);
  try {
    return say();
  } finally {
    speak(before);
  }
}

/**
 * A text in the language that is spoken. Call it where the text is shown, never for a
 * constant of a module: that would keep the language Loom started in.
 */
export const t: TFunction = texts.t;

/** The same in English, for what Claude reads. */
export const inEnglish: TFunction = texts.getFixedT("en-US");

/** The same in each language, to know it again whichever it was written in. */
export const inEachLanguage = (...said: Parameters<TFunction>): string[] =>
  languages.map((language) => String(texts.getFixedT(language)(...said)));

/** English without a comma before the "and", as in all of Loom's texts. */
const lists: Record<Language, Intl.ListFormat> = {
  "en-US": new Intl.ListFormat("en-GB"),
  "de-DE": new Intl.ListFormat("de-DE"),
};

/** "Beds, Paths and Tools", "Beete, Wege und Geräte" */
export const listed = (words: readonly string[]): string => lists[spoken()].format(words);

const choices: Record<Language, Intl.ListFormat> = {
  "en-US": new Intl.ListFormat("en-GB", { type: "disjunction" }),
  "de-DE": new Intl.ListFormat("de-DE", { type: "disjunction" }),
};

/** "Beds, Paths or Tools", "Beete, Wege oder Geräte" */
export const either = (words: readonly string[]): string => choices[spoken()].format(words);
