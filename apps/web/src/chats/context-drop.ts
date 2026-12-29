// Dropping context on the composer: a tab, a tree file, an editor selection, or
// files from the person's computer become chips. Only Loom's own types and OS
// files are taken, never bare `text/plain`: dropping stray text does nothing.

import type { DiffSide, PanelParams } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { useState, type DragEvent } from "react";
import { defaultSide, gitStatusKey } from "../git/git-query.ts";
import { diffKey, useDiffView } from "../git/diff-view-store.ts";
import { loomPathType, loomSelectionType, loomTabType } from "../workbench/drops.ts";
import { tabParams } from "../workbench/panel-kinds.ts";
import { useWorkbenchPlace } from "../workbench/place.ts";
import { useComposerStore } from "./composer-store.ts";
import { chipOfPath, chipOfTab, type ContextChip } from "./context-chips.ts";
import { filesIn, useAddFiles } from "./message-files.ts";

/** What the OS calls a drag of files from the computer. */
const osFiles = "Files";

/** Whether a drag carries something the composer takes. */
export function carriesContext(types: readonly string[]): boolean {
  return types.some(
    (type) =>
      type === loomTabType ||
      type === loomPathType ||
      type === loomSelectionType ||
      type === osFiles,
  );
}

/**
 * The side of a file's change a diff tab shows: the one the person chose, else
 * what isn't staged yet, as the tab itself decides.
 */
export function diffSideOf(
  queryClient: QueryClient,
  workspaceId: string | null,
): (path: string) => DiffSide {
  return (path) => {
    if (!workspaceId) return "unstaged";
    const chosen = useDiffView.getState().sides[diffKey(workspaceId, path)];
    return chosen ?? defaultSide(queryClient.getQueryData(gitStatusKey(workspaceId)), path);
  };
}

/**
 * A tab's context chip, as its menu's "Add to agent context" makes it: a
 * diff tab's chip names the side its tab shows.
 */
export function tabChipOf(
  params: PanelParams,
  queryClient: QueryClient,
  workspaceId: string | null,
): ContextChip | null {
  return chipOfTab(params, diffSideOf(queryClient, workspaceId));
}

/** The editor selection a drag carries: a file's path and its first and last line. */
export interface SelectionDrag {
  path: string;
  start: number;
  end: number;
}

/** The chips that a drag of Loom's own carries. */
function chipsOfDrop(transfer: DataTransfer, sideOf: (path: string) => DiffSide): ContextChip[] {
  const tab = transfer.getData(loomTabType);
  if (tab) {
    const params = tabParams(tab);
    const chip = params && chipOfTab(params, sideOf);
    return chip ? [chip] : [];
  }
  const path = transfer.getData(loomPathType);
  if (path) return [chipOfPath(path)];
  const selection = transfer.getData(loomSelectionType);
  if (selection) {
    const lines = selectionOf(selection);
    return lines ? [{ kind: "lines", ...lines }] : [];
  }
  return [];
}

function selectionOf(value: string): SelectionDrag | null {
  try {
    const parsed = JSON.parse(value) as Partial<SelectionDrag>;
    const { path, start, end } = parsed;
    if (typeof path !== "string" || !Number.isInteger(start) || !Number.isInteger(end)) return null;
    return { path, start: start!, end: end! };
  } catch {
    return null;
  }
}

/** Takes a drag: a copy, or a move when that is all the source allows. */
function allow(event: DragEvent): void {
  event.preventDefault();
  // Kept from the layout behind: dockview's drop zones mustn't show over the composer.
  event.stopPropagation();
  const allowed = event.dataTransfer.effectAllowed;
  event.dataTransfer.dropEffect = allowed === "move" || allowed === "linkMove" ? "move" : "copy";
}

/**
 * Makes an element a drop target for context: it lights while a drag it takes
 * is over it, and adds the drop's chips to the draft `key`. A drag it doesn't
 * take, bare text among them, is dropped on the floor: nothing is pasted. For a
 * chat that opens no files it takes files of the person's computer alone.
 */
export function useContextDrop(key: string, opensFiles: boolean) {
  const [over, setOver] = useState(0);
  const queryClient = useQueryClient();
  const { workspaceId } = useWorkbenchPlace();
  const addChips = useComposerStore((state) => state.addChips);
  const takes = ({ dataTransfer: { types } }: DragEvent) =>
    opensFiles ? carriesContext([...types]) : types.includes(osFiles);
  const addFiles = useAddFiles(key, opensFiles);

  return {
    dropping: over > 0,
    handlers: {
      onDragEnter: (event: DragEvent) => {
        if (!takes(event)) return;
        allow(event);
        setOver((count) => count + 1);
      },
      onDragOver: (event: DragEvent) => {
        if (takes(event)) allow(event);
      },
      onDragLeave: (event: DragEvent) => {
        if (takes(event)) setOver((count) => Math.max(0, count - 1));
      },
      onDrop: (event: DragEvent) => {
        // Nothing is pasted, whatever the drag carried.
        event.preventDefault();
        setOver(0);
        if (!takes(event)) return;
        event.stopPropagation();
        // Files dropped with something of Loom's own are what a browser makes of it.
        const chips = opensFiles
          ? chipsOfDrop(event.dataTransfer, diffSideOf(queryClient, workspaceId))
          : [];
        if (chips.length > 0) addChips(key, chips);
        else addFiles(filesIn(event.dataTransfer));
      },
    },
  };
}
