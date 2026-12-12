// Saving a draft into its Workspace's Worktree (plan phase 8, editing), from
// anywhere: Ctrl S, the close prompt, the "Changed on disk" bar. The save
// sends the hash the draft started from; a file that changed since is
// refused, read again, and the bar then offers the choice.

import type { FileContent } from "@loom/contract";
import { toast } from "@loom/ui/components/sonner";
import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import type { AnyRouter } from "@tanstack/react-router";
import { orpc } from "../rpc/client.ts";
import { editsFile, tabParams } from "../workbench/panel-kinds.ts";
import { refusalOf } from "../workspaces/workspace-refusal.ts";
import { draftKey, useDrafts } from "./drafts.ts";
import { fileKey } from "./files-query.ts";

export interface SaveOptions {
  /**
   * Save over the file on disk as it is now (its hash; null for no file)
   * rather than over the one the draft started from: "Keep mine".
   */
  over?: string | null;
}

/**
 * Saves the Workspace's draft of `path`. Resolves true once it is saved (or
 * when there was nothing to save), false when the save failed and the person
 * was told why.
 */
export async function saveDraft(
  queryClient: QueryClient,
  workspaceId: string,
  path: string,
  options: SaveOptions = {},
): Promise<boolean> {
  const key = draftKey(workspaceId, path);
  const draft = useDrafts.getState().drafts[key];
  if (!draft) return true;
  const checkout = { workspaceId };
  const base = options.over === undefined ? draft.base : options.over;
  const observer = new MutationObserver(queryClient, orpc.files.save.mutationOptions());
  try {
    const { hash } = await observer.mutate({ checkout, path, content: draft.content, base });
    const file: FileContent = { path, content: draft.content, unshown: null, hash };
    queryClient.setQueryData(fileKey(checkout, path), file);
    useDrafts.getState().saved(key, draft.content, hash);
    return true;
  } catch (error) {
    if (refusalOf(error) === "changed-on-disk") {
      // Read the file again: the "Changed on disk" bar shows once it is in.
      void queryClient.invalidateQueries({ queryKey: fileKey(checkout, path), exact: true });
      toast.error(`${path} changed on disk`, {
        description: "Choose whether to keep yours or take the file on disk.",
      });
    } else {
      toast.error(`Couldn't save ${path}`, {
        description: error instanceof Error ? error.message : undefined,
      });
    }
    return false;
  }
}

/** The file tab the URL names as active, in a Workspace: what Ctrl S saves. */
export function activeFile(router: AnyRouter): { workspaceId: string; path: string } | null {
  const workspaceId = router.state.matches
    .map((match) => (match.params as { workspaceId?: string }).workspaceId)
    .find(Boolean);
  const tab = (router.state.location.search as { tab?: unknown }).tab;
  const params = typeof tab === "string" ? tabParams(tab) : undefined;
  if (!workspaceId || !params?.path || !editsFile(params.kind)) return null;
  return { workspaceId, path: params.path };
}
