// Adds a Project: a path typed in any client, or, where the host has one, a
// folder chosen in the system's picker. The server checks that the folder is
// inside a git repository and says why when it isn't.

import { Button } from "@loom/ui/components/button";
import { Input } from "@loom/ui/components/input";
import { toast } from "@loom/ui/components/sonner";
import type { Project } from "@loom/contract";
import { useMutation } from "@tanstack/react-query";
import { FolderOpen } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { host } from "../host.ts";
import { orpc } from "../rpc/client.ts";

export function AddProjectForm({ onAdded }: { onAdded?: (project: Project) => void } = {}) {
  const [path, setPath] = useState("");
  const fieldId = useId();
  const errorId = useId();
  const add = useMutation({
    ...orpc.project.add.mutationOptions(),
    onSuccess: (project) => {
      setPath("");
      toast.success(`Added ${project.name}`);
      onAdded?.(project);
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (path.trim()) add.mutate({ path });
  };

  const choose = async () => {
    const folder = await host.pickFolder().catch(() => null);
    if (!folder) return;
    setPath(folder);
    add.mutate({ path: folder });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2" aria-label="Add a Project">
      <label htmlFor={fieldId} className="text-row font-medium">
        Add a repository
      </label>
      <div className="flex gap-2">
        <Input
          id={fieldId}
          value={path}
          onChange={(event) => {
            setPath(event.target.value);
            if (add.isError) add.reset();
          }}
          placeholder="Full path to a folder in a git repository"
          spellCheck={false}
          autoComplete="off"
          aria-invalid={add.isError || undefined}
          aria-describedby={add.isError ? errorId : undefined}
        />
        {host.has("folderPicker") && (
          <Button
            type="button"
            variant="outline"
            disabled={add.isPending}
            onClick={() => void choose()}
          >
            <FolderOpen />
            Choose folder…
          </Button>
        )}
        <Button type="submit" disabled={add.isPending || !path.trim()}>
          Add
        </Button>
      </div>
      {add.isError && (
        <p id={errorId} role="alert" className="text-row text-destructive">
          {add.error.message}
        </p>
      )}
    </form>
  );
}
