// Settings → Theme: the ones Loom ships, side by side.

import { Button } from "@loom/ui/components/button";
import { shippedThemes } from "@loom/ui/lib/theme";
import { themeOf } from "./look.ts";
import { Section } from "./section.tsx";
import { useSaveSettings, useSettings } from "./settings-query.ts";

export function ThemeSection() {
  const settings = useSettings();
  const save = useSaveSettings();
  const chosen = settings && themeOf(settings.theme);
  return (
    <Section
      id="theme"
      title="Theme"
      note="Colours, corners and fonts, the code editor's too. Each has a light and a dark side."
    >
      <div role="group" aria-labelledby="theme-label" className="flex flex-wrap gap-1">
        {Object.entries(shippedThemes).map(([id, theme]) => (
          <Button
            key={id}
            size="sm"
            variant="choice"
            aria-pressed={theme === chosen}
            onClick={() => save({ theme: id })}
          >
            {theme.name}
          </Button>
        ))}
      </div>
    </Section>
  );
}
