// What a Workspace's "…" holds, on its row in the sidebar and in its page's top bar.

import { workspaceActions, type Session, type Workspace } from "@loom/contract";
import { t } from "@loom/language";
import type { AnyRouter } from "@tanstack/react-router";
import { copyText } from "../shell/copy-text.ts";
import { workspaceLink } from "../shell/links.ts";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { withheldWords } from "./withheld.ts";
import { askForDialog, focusedNow } from "./workspace-commands.ts";

/** `session` is the Session the Workspace shows (`workspaceSession`). */
export function workspaceMenu(
  router: AnyRouter,
  workspace: Workspace,
  session: Session | undefined,
): TreeMenuItem[] {
  const can = workspaceActions(workspace, session);
  /** The dialogs of Land and Close are on the Workspace's page: go there, and ask. */
  const ask = async (dialog: "landing" | "closing") => {
    const opener = focusedNow();
    await router.navigate(workspaceLink(workspace));
    askForDialog(dialog, workspace.id, opener);
  };
  const branch = workspace.worktree?.branch;
  const path = workspace.worktree?.path;
  return [
    {
      label: t("workspaces.menu.copyBranch"),
      run: () => branch && copyText(branch, "branchName"),
      withheld: branch ? null : t("workspaces.menu.notMade"),
    },
    {
      label: t("workspaces.menu.copyPath"),
      run: () => path && copyText(path, "worktreePath"),
      withheld: path ? null : t("workspaces.menu.notMade"),
    },
    {
      label: t("workspaces.menu.land"),
      run: () => void ask("landing"),
      withheld: can.land.allowed ? null : withheldWords("landing", can.land.reason),
      separated: true,
    },
    {
      label: t("workspaces.menu.close"),
      run: () => void ask("closing"),
      withheld: can.close.allowed
        ? null
        : workspace.state === "landing"
          ? t("workspaces.menu.landingCloses")
          : withheldWords("closing", can.close.reason),
      destructive: true,
    },
  ];
}
