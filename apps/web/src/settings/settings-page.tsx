// Settings, a page. The Projects are managed here too, and Doctor is one press
// away.

import { Button } from "@loom/ui/components/button";
import { Input } from "@loom/ui/components/input";
import { Link } from "@tanstack/react-router";
import { Stethoscope } from "lucide-react";
import { useState } from "react";
import type { Settings } from "@loom/contract";
import { ProjectsSection } from "../projects/projects-section.tsx";
import { doctorLink } from "../shell/links.ts";
import { Page } from "../shell/page.tsx";
import { BranchPrefixField } from "./branch-prefix-field.tsx";
import { DevicesSection } from "./devices-section.tsx";
import { KeybindingsEditor } from "./keybindings-editor.tsx";
import { PublicOriginField } from "./public-origin-field.tsx";
import { StartAtSignInSection } from "./start-at-sign-in-section.tsx";
import { useSaveSettings, useSettings } from "./settings-query.ts";

const themes: { value: Settings["theme"]; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Soft dark" },
];

export function SettingsPage() {
  const settings = useSettings();
  const save = useSaveSettings();
  return (
    <Page
      title="Settings"
      note="Settings are saved by the Loom server, so every window and browser shares them."
    >
      {settings === undefined ? (
        <p aria-busy="true" className="text-row text-muted-foreground">
          Loading settings…
        </p>
      ) : (
        <>
          <ProjectsSection />
          <section aria-labelledby="theme-label" className="flex items-center gap-4">
            <h2 id="theme-label" className="w-24 text-row font-medium">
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
          <StartAtSignInSection />
          <WorktreeRootField
            key={`root ${settings.worktreeRoot ?? ""}`}
            root={settings.worktreeRoot}
            onSave={(worktreeRoot) => save({ worktreeRoot })}
          />
          <BranchPrefixField
            key={JSON.stringify(settings.branchPrefix)}
            setting={settings.branchPrefix}
            onSave={(branchPrefix) => save({ branchPrefix })}
          />
          <section aria-labelledby="keys-label" className="flex flex-col gap-2">
            <h2 id="keys-label" className="text-row font-medium">
              Keyboard shortcuts
            </h2>
            <KeybindingsEditor
              overrides={settings.keybindings}
              onChange={(keybindings) => save({ keybindings })}
            />
          </section>
          <PublicOriginField
            key={`origins ${settings.publicOrigins.join(" ")}`}
            origins={settings.publicOrigins}
            onSave={(publicOrigins) => save({ publicOrigins })}
          />
          <DevicesSection />
          <section aria-labelledby="doctor-label" className="flex flex-col items-start gap-2">
            <h2 id="doctor-label" className="text-row font-medium">
              Doctor
            </h2>
            <p className="text-row text-muted-foreground">
              Checks what Loom needs on this machine, and says how to fix what is missing.
            </p>
            <Button variant="outline" size="sm" asChild>
              <Link {...doctorLink}>
                <Stethoscope />
                Open Doctor
              </Link>
            </Button>
          </section>
        </>
      )}
    </Page>
  );
}

/** Where new Worktrees go; blank is the default. */
function WorktreeRootField({
  root,
  onSave,
}: {
  root: string | null;
  onSave: (root: string | null) => void;
}) {
  const [value, setValue] = useState(root ?? "");
  const next = value.trim() || null;
  return (
    <section aria-labelledby="root-label" className="flex flex-col gap-2">
      <h2 id="root-label" className="text-row font-medium">
        Worktree root
      </h2>
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(next);
        }}
      >
        <Input
          aria-labelledby="root-label"
          placeholder="Default: your home folder, then loom\worktrees"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        <Button type="submit" size="sm" variant="outline" disabled={next === root}>
          Save
        </Button>
      </form>
      <p className="text-2xs text-muted-foreground">
        New workspaces make their Worktrees here, outside every Project. Existing ones stay where
        they are.
      </p>
    </section>
  );
}
