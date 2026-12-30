// What goes before the slug of a branch Loom makes for a new Workspace
// (docs/adr/0002-new-workspace-from-a-source.md): the person's git username,
// which the server works out per Project; a prefix of their own; or none. A
// preview shows the branch it gives.

import {
  branchNameFor,
  branchPrefixText,
  hasRepository,
  type BranchPrefixSetting,
} from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Input } from "@loom/ui/components/input";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Around } from "../around.tsx";
import { useProjects } from "../projects/projects-query.ts";
import { orpc } from "../rpc/client.ts";

const kinds = {
  "git-username": () => t("settings.worktrees.gitUsername"),
  custom: () => t("settings.worktrees.custom"),
  none: () => t("settings.worktrees.none"),
} satisfies Record<BranchPrefixSetting["kind"], () => string>;

export function BranchPrefixField({
  setting,
  onSave,
}: {
  setting: BranchPrefixSetting;
  onSave: (setting: BranchPrefixSetting) => void;
}) {
  const labelId = useId();
  const errorId = useId();
  const [kind, setKind] = useState(setting.kind);
  const [custom, setCustom] = useState(setting.kind === "custom" ? setting.prefix : "");
  const parsed = branchPrefixText.safeParse(custom);
  const problem =
    kind === "custom" && custom !== "" && !parsed.success ? parsed.error.issues[0]?.message : null;

  // The username as the server works it out, for the first Project with a repository.
  const first = useProjects()?.find(hasRepository);
  const resolved = useQuery({
    ...orpc.workspace.baseBranches.queryOptions({ input: { projectId: first?.id ?? "" } }),
    enabled: first !== undefined && setting.kind === "git-username",
    staleTime: 30_000,
  }).data?.prefix;

  const example = t("settings.worktrees.example");
  const preview =
    kind === "none"
      ? branchNameFor(null, example)
      : kind === "custom"
        ? parsed.success
          ? branchNameFor(parsed.data, example)
          : null
        : resolved !== undefined && setting.kind === "git-username"
          ? branchNameFor(resolved, example)
          : null;
  const next: BranchPrefixSetting | null =
    kind === "custom" ? (parsed.success ? { kind, prefix: parsed.data } : null) : { kind };
  const unchanged =
    next !== null &&
    next.kind === setting.kind &&
    (next.kind !== "custom" || (setting.kind === "custom" && next.prefix === setting.prefix));

  return (
    <section aria-labelledby={labelId} className="flex flex-col gap-2">
      <h3 id={labelId} className="text-row font-medium">
        {t("settings.worktrees.prefix")}
      </h3>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (next) onSave(next);
        }}
      >
        <div role="group" aria-labelledby={labelId} className="flex gap-1">
          {(Object.keys(kinds) as BranchPrefixSetting["kind"][]).map((each) => (
            <Button
              key={each}
              type="button"
              size="sm"
              variant="choice"
              aria-pressed={kind === each}
              onClick={() => setKind(each)}
            >
              {kinds[each]()}
            </Button>
          ))}
        </div>
        {kind === "custom" && (
          <Input
            aria-label={t("settings.worktrees.customPrefix")}
            placeholder={t("settings.worktrees.prefixExample")}
            value={custom}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? errorId : undefined}
            onChange={(event) => setCustom(event.target.value)}
            className="w-48"
          />
        )}
        <Button type="submit" size="sm" variant="outline" disabled={next === null || unchanged}>
          {t("settings.save")}
        </Button>
      </form>
      {problem && (
        <p id={errorId} role="alert" className="text-2xs text-destructive">
          {problem}
        </p>
      )}
      <p className="text-2xs text-muted-foreground">
        {preview ? (
          <Around
            text={(branch) =>
              kind === "git-username" && first
                ? t("settings.worktrees.branchIn", { title: example, project: first.name, branch })
                : t("settings.worktrees.branchIs", { title: example, branch })
            }
          >
            <span className="font-mono">{preview}</span>
          </Around>
        ) : (
          t("settings.worktrees.onceSaved")
        )}
        {kind === "git-username" && ` ${t("settings.worktrees.whichUsername")}`}
      </p>
    </section>
  );
}
