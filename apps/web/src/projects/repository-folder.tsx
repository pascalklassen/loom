// The field for a repository's folder, or another one: a path typed in any client or, where
// the host has one, a folder chosen in the system's picker. The server checks
// the folder and says why when it can't take it.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Input } from "@loom/ui/components/input";
import { FolderOpen } from "lucide-react";
import { useId, type ReactNode } from "react";
import { host } from "../host.ts";

/** The folder the person picks in the system's picker, or null: none picked, or no picker here. */
export const pickFolder = (): Promise<string | null> => host.pickFolder().catch(() => null);

export const hasFolderPicker = (): boolean => host.has("folderPicker");

export function RepositoryFolder({
  value,
  onChange,
  problem,
  disabled,
  label = t("projects.repositoryFolder"),
  children,
}: {
  value: string;
  onChange: (folder: string) => void;
  /** Why the server refused it, in its words. */
  problem?: string | undefined;
  disabled?: boolean;
  /** What the folder is for. */
  label?: string;
  /** At the end of its line. */
  children?: ReactNode;
}) {
  const problemId = useId();
  return (
    <div className="flex w-full flex-col gap-1.5">
      <div className="flex w-full gap-2">
        <Input
          variant="path"
          aria-label={label}
          // It shows because the person asked for it.
          autoFocus
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={t("projects.folderExample")}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          aria-invalid={problem !== undefined || undefined}
          aria-describedby={problem === undefined ? undefined : problemId}
        />
        {hasFolderPicker() && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={t("projects.chooseFolder")}
            title={t("projects.chooseFolder")}
            disabled={disabled}
            onClick={() => void pickFolder().then((folder) => folder && onChange(folder))}
          >
            <FolderOpen />
          </Button>
        )}
        {children}
      </div>
      {problem !== undefined && (
        <p id={problemId} role="alert" className="text-row wrap-anywhere text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}
