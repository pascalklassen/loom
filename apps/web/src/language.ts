// Speaks the language this device was last told, before the first render: main.tsx imports
// it for that. The settings on the server decide (settings/chosen-language.ts). A window for
// pictures is told in its address (apps/desktop/src/main/pictures.ts), since it is a new device
// each time.

import { firstLanguage, languages, speak, type Language } from "@loom/language";

const hintKey = "loom.language";

export function hintedLanguage(): Language {
  try {
    const told = new URLSearchParams(location.search).get("language");
    const hint = told ?? localStorage.getItem(hintKey);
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
