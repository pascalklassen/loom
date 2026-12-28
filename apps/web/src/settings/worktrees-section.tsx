// Settings → Worktrees: the folder new ones go in, and how their branches are
// named.

import { Button } from "@loom/ui/components/button";
import { Input } from "@loom/ui/components/input";
import { useState } from "react";
import { BranchPrefixField } from "./branch-prefix-field.tsx";
import { Section } from "./section.tsx";
import { useSaveSettings, useSettings } from "./settings-query.ts";

export function WorktreesSection() {
  const settings = useSettings();
  const save = useSaveSettings();
  if (!settings) return null;
  return (
    <Section id="worktrees" title="Worktrees">
      <WorktreeRootField
        key={`root ${settings.worktreeRoot ?? ""}`}
        root={settings.worktreeRoot}
        onSave={(worktreeRoot) => save({ worktreeRoot })}
      />
      <BranchPrefixField
        key={`prefix ${JSON.stringify(settings.branchPrefix)}`}
        setting={settings.branchPrefix}
        onSave={(branchPrefix) => save({ branchPrefix })}
      />
    </Section>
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
      <h3 id="root-label" className="text-row font-medium">
        Worktree root
      </h3>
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
        New Workspaces make their Worktrees here, outside every Project. Existing ones stay where
        they are.
      </p>
    </section>
  );
}
