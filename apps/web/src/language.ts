// Speaks the language this device was last told, before the first render: main.tsx imports
// it for that. The settings on the server decide (settings/chosen-language.ts).

import { firstLanguage, languages, speak, type Language } from "@loom/language";

const hintKey = "loom.language";

export function hintedLanguage(): Language {
  try {
    const hint = localStorage.getItem(hintKey);
    return languages.find((each) => each === hint) ?? firstLanguage;
  } catch {
    // Storage is off.
    return firstLanguage;
  }
}

export function hintLanguage(language: Language): void {
  try {
    localStorage.setItem(hintKey, language);
  } catch {
    // Each load starts in Loom's first language, until the settings are here.
  }
}

export function speakInThisWindow(language: Language): void {
  speak(language);
  document.documentElement.lang = language;
}

speakInThisWindow(hintedLanguage());
