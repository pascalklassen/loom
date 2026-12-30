// Speaks the language this device was last told, before the first render: main.tsx imports
// it for that. Until every text has a German one there is no choice for it in Settings,
// only this entry in the browser's storage: loom.language = de-DE.

import { firstLanguage, languages, speak } from "@loom/language";

const hintKey = "loom.language";

function hinted() {
  try {
    const hint = localStorage.getItem(hintKey);
    return languages.find((each) => each === hint) ?? firstLanguage;
  } catch {
    // Storage is off.
    return firstLanguage;
  }
}

const language = hinted();
speak(language);
document.documentElement.lang = language;
