// Closing tabs (docs/STYLEGUIDE.md, A way back out): a tab whose file has a
// draft asks Save, Don't save or Cancel before it closes, and Cancel is the
// default. Every close the person asks for goes through `useCloseTabs`: the
// close mark, the tab menu, and Delete on a focused tab.

import { Button } from "@loom/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@loom/ui/components/dialog";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { IDockviewPanel } from "dockview-react";
import { useCallback, useRef } from "react";
import { create } from "zustand";
import { draftKey, useDrafts } from "../files/drafts.ts";
import { saveDraft } from "../files/save-file.ts";
import { editsFile, panelParamsOf } from "./panel-kinds.ts";
import { useWorkbenchPlace } from "./place.ts";

type Choice = "save" | "discard" | "cancel";

interface PromptState {
  /** The file whose tab is closing, while the person is asked. */
  asking: { path: string; answer: (choice: Choice) => void } | null;
}

const usePrompt = create<PromptState>()(() => ({ asking: null }));

function ask(path: string): Promise<Choice> {
  usePrompt.getState().asking?.answer("cancel");
  return new Promise((resolve) => {
    usePrompt.setState({
      asking: {
        path,
        answer: (choice) => {
          usePrompt.setState({ asking: null });
          resolve(choice);
        },
      },
    });
  });
}

/** The path of the tab's file, when the person has a draft of it in this Workspace. */
export function draftPathOf(panel: IDockviewPanel, workspaceId: string | null): string | null {
  const params = panelParamsOf(panel.params);
  if (!workspaceId || !params?.path || !editsFile(params.kind)) return null;
  return useDrafts.getState().drafts[draftKey(workspaceId, params.path)] ? params.path : null;
}

/**
 * Closes tabs in order, asking first for each one with a draft. Cancel, or a
 * save that fails, stops there: the rest stay open.
 */
export function useCloseTabs(): (panels: readonly IDockviewPanel[]) => Promise<void> {
  const { workspaceId } = useWorkbenchPlace();
  const queryClient = useQueryClient();
  return useCallback(
    (panels) => closeTabs(panels, workspaceId, queryClient),
    [workspaceId, queryClient],
  );
}

async function closeTabs(
  panels: readonly IDockviewPanel[],
  workspaceId: string | null,
  queryClient: QueryClient,
): Promise<void> {
  for (const panel of panels) {
    const path = draftPathOf(panel, workspaceId);
    if (workspaceId && path !== null) {
      const choice = await ask(path);
      if (choice === "cancel") return;
      if (choice === "save" && !(await saveDraft(queryClient, workspaceId, path))) return;
      if (choice === "discard") useDrafts.getState().drop(draftKey(workspaceId, path));
    }
    // It may have gone while the person was asked.
    if (panel.group?.panels.includes(panel)) panel.api.close();
  }
}

/** The question, while a tab with a draft is closing. The wide workbench mounts it once. */
export function ClosePrompt() {
  const asking = usePrompt((state) => state.asking);
  const cancel = useRef<HTMLButtonElement>(null);
  const name = asking ? asking.path.slice(asking.path.lastIndexOf("/") + 1) : "";
  return (
    <Dialog open={asking !== null} onOpenChange={(open) => !open && asking?.answer("cancel")}>
      <DialogContent
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          cancel.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Save your changes to {name}?</DialogTitle>
          <DialogDescription>
            <span className="font-mono">{asking?.path}</span> has edits that aren't saved. If you
            don't save them, they're lost.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button ref={cancel} variant="outline" onClick={() => asking?.answer("cancel")}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={() => asking?.answer("discard")}>
            Don't save
          </Button>
          <Button onClick={() => asking?.answer("save")}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
