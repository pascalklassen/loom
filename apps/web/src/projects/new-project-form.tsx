// Makes a Project: its name, and a repository's folder if it has one. The
// folder's name is offered as the Project's until the person writes their own.
// An empty Loom shows it as its page, New Project as a dialog, and a question that needs
// a Project first as a part of it.

import { t } from "@loom/language";
import type { Project } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { Input } from "@loom/ui/components/input";
import { touchSized } from "@loom/ui/lib/touch";
import { cn } from "@loom/ui/lib/class-names";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Folder, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { whyFailed, withReason } from "../failure.ts";
import { addMade } from "../live/live-query.ts";
import { orpc } from "../rpc/client.ts";
import { projectsQuery } from "./projects-query.ts";
import { hasFolderPicker, pickFolder, RepositoryFolder } from "./repository-folder.tsx";

/** What a folder is called, on any system. */
const folderName = (path: string) =>
  path
    .trim()
    .split(/[\\/]+/)
    .filter(Boolean)
    .at(-1) ?? "";

export function NewProjectForm({
  heading,
  large,
  nameOnly,
  onMade,
}: {
  /** The question over the name, whose field has this id. */
  heading: (nameId: string) => ReactNode;
  /** Where it is the whole page. */
  large?: boolean;
  /** Where it is a step of something else: a repository can come later. */
  nameOnly?: boolean;
  /** Where the person goes on from here. */
  onMade: (project: Project) => void;
}) {
  const nameId = useId();
  const [name, setName] = useState("");
  const [offered, setOffered] = useState("");
  // Null while there is none.
  const [folder, setFolder] = useState<string | null>(null);
  const [leftOut, setLeftOut] = useState(false);
  const queryClient = useQueryClient();
  const add = useMutation({
    ...orpc.project.add.mutationOptions(),
    onSuccess: (project) => {
      // The Project's page finds it in the list.
      addMade(queryClient, projectsQuery, project);
      onMade(project);
    },
  });

  const change = (next: string | null) => {
    const offer = folderName(next ?? "");
    if (name.trim() === "" || name === offered) setName(offer);
    setOffered(offer);
    setFolder(next);
    setLeftOut(next === null);
    if (add.isError) add.reset();
  };
  const choose = async () => {
    if (!hasFolderPicker()) return change("");
    const picked = await pickFolder();
    if (picked) change(picked);
  };

  const path = folder?.trim();
  return (
    <form
      aria-label={t("projects.new")}
      className={cn("flex max-w-xl min-w-0 flex-col items-start", nameOnly ? "gap-2" : "gap-4")}
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() && !add.isPending) add.mutate({ name, ...(path ? { path } : {}) });
      }}
    >
      {heading(nameId)}
      <Input
        id={nameId}
        variant={large ? "large" : "default"}
        // On a touch screen it would open the keyboard over what the page says.
        autoFocus={!nameOnly && !touchSized()}
        placeholder={t("projects.nameExample")}
        maxLength={200}
        autoComplete="off"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      {nameOnly ? null : folder === null ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button type="button" variant="outline" autoFocus={leftOut} onClick={() => void choose()}>
            <Folder />
            {hasFolderPicker() ? t("projects.chooseRepository") : t("projects.addFolder")}
          </Button>
          <span className="text-row text-muted-foreground">{t("projects.onlyWithCode")}</span>
        </div>
      ) : (
        <RepositoryFolder
          value={folder}
          onChange={change}
          problem={add.isError ? whyFailed(add.error) : undefined}
          disabled={add.isPending}
        >
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("projects.leaveOut")}
            title={t("projects.leaveOut")}
            onClick={() => change(null)}
          >
            <X />
          </Button>
        </RepositoryFolder>
      )}
      {folder === null && add.isError && (
        <p role="alert" className="text-row wrap-anywhere text-destructive">
          {withReason(t("projects.createFailed"), add.error)}
        </p>
      )}
      <Button type="submit" disabled={!name.trim() || add.isPending}>
        {t("projects.create")}
      </Button>
    </form>
  );
}
