// "Export…" for a Page, a Project or everything: what it is open for, and the export it
// follows. The shell shows the dialog, so every menu and Settings open the same one,
// and an export goes on when it is closed.

import type { ExportAs, ExportOf, ExportStatus } from "@loom/contract";
import { t } from "@loom/language";
import { create } from "zustand";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { focusedNow } from "../workspaces/workspace-commands.ts";

/** `lost` when Loom started anew without it, so that nobody can say what is left of it. */
export type FollowedExport = ExportStatus & { lost?: true };

interface ExportState {
  open: boolean;
  /** What is asked for, or the last thing that was. */
  of: ExportOf | null;
  /** What is to come out. */
  as: ExportAs;
  /** The export the dialog shows, as last heard of. Null while it asks. */
  followed: FollowedExport | null;
  /** The one this window began: it says how that ended, also once the dialog is closed. */
  own: string | null;
  /** What had the focus as it was asked for. */
  opener: HTMLElement | null;
}

export const useExport = create<ExportState>()(() => ({
  open: false,
  of: null,
  as: "loom",
  followed: null,
  own: null,
  opener: null,
}));

/** Opens the dialog. While Loom makes an export, that one shows. */
export function askToExport(of: ExportOf): void {
  const { followed } = useExport.getState();
  useExport.setState({
    open: true,
    of,
    as: "loom",
    followed: followed?.state === "running" ? followed : null,
    opener: focusedNow(),
  });
}

/** "Export…" in the menu of a Page or a Project. */
export const exportItem = (of: ExportOf, withheld: string | null = null): TreeMenuItem => ({
  label: t("export.menu"),
  run: () => askToExport(of),
  withheld,
});

/** Takes in what the server says now. Answers the window's own export if it just ended unseen. */
export function heardOf(status: ExportStatus | null): ExportStatus | null {
  const { open, followed, own } = useExport.getState();
  const now = ((): FollowedExport | null => {
    if (status && status.id === followed?.id) return status;
    if (followed?.state === "running") {
      return { ...followed, state: "failed", why: t("export.closedMeanwhile"), lost: true };
    }
    return open && status?.state === "running" ? status : followed;
  })();
  if (now === followed) return null;
  useExport.setState({ followed: now });
  const ended = followed?.state === "running" && now?.state !== "running";
  return ended && !open && now?.id === own ? now : null;
}

/** The export this window just began. The server may have said more of it already. */
export function began(status: ExportStatus): void {
  const { followed } = useExport.getState();
  useExport.setState({
    own: status.id,
    followed: followed?.id === status.id ? followed : status,
  });
}
