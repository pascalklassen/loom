// Settings → Language: what Loom says, in English or German. The window loads anew in
// the one picked (chosen-language.ts), and the focus is still on it then.

import { languages, spoken, t, type Language } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { useEffect, useRef } from "react";
import { Section } from "./section.tsx";
import { useSaveSettings, useSettings } from "./settings-query.ts";

/** Each by its own name, for someone who reads only that one. */
const names: Record<Language, string> = { "en-US": "English", "de-DE": "Deutsch" };

const pickedKey = "loom.language-picked";

export function LanguageSection() {
  const now = useSettings()?.language;
  const save = useSaveSettings();
  const picked = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (wasPicked()) picked.current?.focus();
  }, []);
  return (
    <Section id="language" title={t("settings.language")}>
      <div role="group" aria-labelledby="language-label" className="flex gap-1">
        {languages.map((each) => (
          <Button
            key={each}
            ref={each === now ? picked : undefined}
            lang={each}
            size="sm"
            variant="choice"
            aria-pressed={each === now}
            onClick={() => {
              if (each === now) return;
              notePick(each);
              save({ language: each });
            }}
          >
            {names[each]}
          </Button>
        ))}
      </div>
    </Section>
  );
}

function notePick(language: Language): void {
  try {
    sessionStorage.setItem(pickedKey, language);
  } catch {
    // Storage is off: the window doesn't load anew, and the focus starts at its top.
  }
}

/** Whether this window loaded because of a pick made here. Says so once, and not of one that was refused. */
function wasPicked(): boolean {
  try {
    const was = sessionStorage.getItem(pickedKey) === spoken();
    sessionStorage.removeItem(pickedKey);
    return was;
  } catch {
    return false;
  }
}
