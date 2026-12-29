// What fills New Workspace in for the person: something picked to make it from, with
// the name and the first message that brings. A Page's "Start Workspace" does the same
// from outside, before the dialog opens.

import { newWorkspaceComposerKey, useComposerStore } from "../chats/composer-store.ts";
import {
  pickedMessage,
  pickedName,
  useNewWorkspaceStore,
  type Picked,
} from "./new-workspace-store.ts";

/** Whether the first message is only what this wrote for what was picked, or nothing. */
function isFilledIn(projectId: string): boolean {
  const written = useComposerStore.getState().words[newWorkspaceComposerKey(projectId)] ?? "";
  const picked = useNewWorkspaceStore.getState().drafts[projectId]?.picked;
  return written.trim() === "" || (!!picked && written === pickedMessage(picked));
}

/** Picks it for this Project's next Workspace. A first message the person wrote stays. */
export function fillInPick(projectId: string, picked: Picked): void {
  if (isFilledIn(projectId)) {
    useComposerStore
      .getState()
      .setWords(newWorkspaceComposerKey(projectId), pickedMessage(picked) ?? "");
  }
  useNewWorkspaceStore
    .getState()
    .update(projectId, { picked, query: "", name: pickedName(picked), branchName: null });
}

/**
 * Takes a picked Page along to another Project, with its name and first message: an
 * issue, a PR or a branch is one Project's own, a Page may start a change in any.
 */
export function takePageAlong(from: string, to: string): void {
  const { drafts, update } = useNewWorkspaceStore.getState();
  const { picked = null, name = "" } = drafts[from] ?? {};
  if (picked?.kind !== "page") return;
  const { setWords, handOn } = useComposerStore.getState();
  const [here, there] = [newWorkspaceComposerKey(from), newWorkspaceComposerKey(to)];
  // What the person wrote goes along, and stays where it was already; what was only
  // filled in gives way to it.
  if (isFilledIn(to)) setWords(there, "");
  else if (isFilledIn(from)) setWords(here, "");
  handOn(here, there);
  update(to, { picked, name, query: "", branchName: null });
  update(from, { picked: null, name: "" });
}
