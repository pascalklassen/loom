import { Button } from "@loom/ui/components/button";
import { createFileRoute } from "@tanstack/react-router";
import type { Settings } from "@loom/contract";
import { KeybindingsEditor } from "../settings/keybindings-editor.tsx";
import { useSaveSettings, useSettings } from "../settings/settings-query.ts";
import { PlaceholderPage } from "../shell/placeholder-page.tsx";

export const Route = createFileRoute("/settings")({ component: SettingsPage });

const themes: { value: Settings["theme"]; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Soft dark" },
];

function SettingsPage() {
  const settings = useSettings();
  const save = useSaveSettings();
  return (
    <PlaceholderPage
      title="Settings"
      note="Settings are saved by the Loom server, so every window and browser shares them."
    >
      {settings === undefined ? (
        <p aria-busy="true" className="text-sm text-muted-foreground">
          Loading settings…
        </p>
      ) : (
        <>
          <section aria-labelledby="theme-label" className="flex items-center gap-4">
            <h2 id="theme-label" className="w-24 text-sm font-medium">
              Theme
            </h2>
            <div role="group" aria-labelledby="theme-label" className="flex gap-1">
              {themes.map((theme) => (
                <Button
                  key={theme.value}
                  size="sm"
                  variant={settings.theme === theme.value ? "secondary" : "ghost"}
                  aria-pressed={settings.theme === theme.value}
                  onClick={() => save({ theme: theme.value })}
                >
                  {theme.label}
                </Button>
              ))}
            </div>
          </section>
          <section aria-labelledby="keys-label" className="flex flex-col gap-2">
            <h2 id="keys-label" className="text-sm font-medium">
              Keyboard shortcuts
            </h2>
            <KeybindingsEditor
              overrides={settings.keybindings}
              onChange={(keybindings) => save({ keybindings })}
            />
          </section>
        </>
      )}
    </PlaceholderPage>
  );
}
