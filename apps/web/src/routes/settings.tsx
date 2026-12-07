import { Button } from "@loom/ui/components/button";
import type { ThemePreference } from "@loom/ui/lib/document-theme";
import { createFileRoute } from "@tanstack/react-router";
import { PlaceholderPage } from "../shell/placeholder-page.tsx";
import { useThemePreference } from "../shell/theme-preference.ts";

export const Route = createFileRoute("/settings")({ component: Settings });

const themes: { value: ThemePreference; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Soft dark" },
];

function Settings() {
  const preference = useThemePreference((state) => state.preference);
  const setPreference = useThemePreference((state) => state.setPreference);
  return (
    <PlaceholderPage
      title="Settings"
      note="Settings are stored on the server from phase 3. Until then the theme lasts for this page."
    >
      <section aria-labelledby="theme-label" className="flex items-center gap-4">
        <h2 id="theme-label" className="w-24 text-sm font-medium">
          Theme
        </h2>
        <div role="group" aria-labelledby="theme-label" className="flex gap-1">
          {themes.map((theme) => (
            <Button
              key={theme.value}
              size="sm"
              variant={preference === theme.value ? "secondary" : "ghost"}
              aria-pressed={preference === theme.value}
              onClick={() => setPreference(theme.value)}
            >
              {theme.label}
            </Button>
          ))}
        </div>
      </section>
    </PlaceholderPage>
  );
}
