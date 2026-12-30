// Closing tabs (docs/STYLEGUIDE.md, A way back out): a tab whose file has a
// draft asks Save, Don't save or Cancel before it closes, and Cancel is the
// default. Every close the person asks for goes through `useCloseTabs` (or
// `closeTabs` outside React): the close mark, the tab menu, Delete on a
// focused tab, and Alt W.

import { t } from "@loom/language";
import { Filled, slot } from "../filled.tsx";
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
import { useCallback, useEffect, useRef } from "react";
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

export async function closeTabs(
  panels: readonly IDockviewPanel[],
  workspaceId: string | null,
  queryClient: QueryClient,
): Promise<void> {
  for (const panel of panels) {
    if (!(await letGo(draftPathOf(panel, workspaceId), workspaceId, queryClient))) return;
    // It may have gone while the person was asked.
    if (panel.group?.panels.includes(panel)) panel.api.close();
  }
}

/**
 * Whether the file at `path`, if it has a draft, may go out of view: asked
 * Save, Don't save or Cancel. Saving or dropping the draft is done here.
 */
async function letGo(
  path: string | null,
  workspaceId: string | null,
  queryClient: QueryClient,
): Promise<boolean> {
  if (!workspaceId || path === null) return true;
  if (!useDrafts.getState().drafts[draftKey(workspaceId, path)]) return true;
  const choice = await ask(path);
  if (choice === "cancel") return false;
  if (choice === "save") return saveDraft(queryClient, workspaceId, path);
  useDrafts.getState().drop(draftKey(workspaceId, path));
  return true;
}

/**
 * Closing a tab without docking (a phone): resolves true once the tab of the
 * file at `path` (null for a tab that isn't a file) may close, after asking
 * when it has a draft.
 */
export function useCloseTabOf(): (path: string | null) => Promise<boolean> {
  const { workspaceId } = useWorkbenchPlace();
  const queryClient = useQueryClient();
  return useCallback((path) => letGo(path, workspaceId, queryClient), [workspaceId, queryClient]);
}

/** The question, while a tab with a draft is closing. The workbench mounts it once. */
export function ClosePrompt() {
  const asking = usePrompt((state) => state.asking);
  const cancel = useRef<HTMLButtonElement>(null);
  // Leaving Code while asked (Back, say) cancels: nothing closes, and no question waits for the next visit.
  useEffect(() => () => usePrompt.getState().asking?.answer("cancel"), []);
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
          <DialogTitle>{t("workbench.askSave", { name })}</DialogTitle>
          <DialogDescription>
            <Filled text={t("workbench.losesEdits", { path: slot })}>
              <span className="font-mono">{asking?.path}</span>
            </Filled>
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button ref={cancel} variant="outline" onClick={() => asking?.answer("cancel")}>
            {t("common.cancel")}
          </Button>
          <Button variant="destructive" onClick={() => asking?.answer("discard")}>
            {t("workbench.dontSave")}
          </Button>
          <Button onClick={() => asking?.answer("save")}>{t("common.save")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
