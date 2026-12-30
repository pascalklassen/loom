// The commands Search finds, below everything else: Loom's own places, such as Home
// and Settings, and every action that can run where the person is.

import { t } from "@loom/language";
import { fold, itemReference, matchName, type Named } from "@loom/contract";
import { actionById, actions, type ActionContext } from "../keyboard/actions.ts";
import { projectHere } from "../shell/here.ts";
import { sameCode } from "../shell/links.ts";
import { useDockApi } from "../workbench/dock-api.ts";
import { useNewWorkspaceStore } from "../workspaces/new-workspace-store.ts";
import { allPlaces, type PlaceData } from "./places.ts";

export interface FoundCommand {
  id: string;
  title: string;
  /** Beside the title: whose settings they are, say. */
  detail?: string;
  /** Why it can't run now. */
  withheld?: string | null;
  /** An action whose shortcut does the same. */
  shortcutOf?: string;
  run: () => void;
}

export function findCommands(
  typed: string,
  words: readonly string[],
  context: ActionContext,
  data: PlaceData,
): FoundCommand[] {
  const { router } = context;
  const found: { command: FoundCommand; rank: number }[] = [];
  const offer = (command: FoundCommand, keywords = "") => {
    const rank = rankOf(typed, command.title, `${command.detail ?? ""} ${keywords}`, words);
    if (rank !== null) found.push({ command, rank });
  };
  for (const { id, title, detail, keywords, link, shortcutOf } of allPlaces(data)) {
    const run = () => {
      const isShown =
        useDockApi.getState().api &&
        router.buildLocation(link).pathname === router.state.location.pathname;
      void router.navigate(isShown ? { ...link, ...sameCode } : link);
    };
    offer({ id, title, detail, shortcutOf, run }, keywords);
  }
  for (const { id, title, group, keywords, available, withheld, run } of actions) {
    if (group === null || available?.(context) === false) continue;
    offer(
      {
        id,
        title: title(),
        withheld: withheld?.(context),
        shortcutOf: id,
        run: () => run(context),
      },
      keywords?.(),
    );
  }
  const commands = found.toSorted((a, b) => a.rank - b.rank).map(({ command }) => command);
  const fromItem = workspaceFrom(typed, context);
  return fromItem ? [fromItem, ...commands] : commands;
}

/** By how its title begins, by its title, then by its keywords too, then by its title but for a slip. */
function rankOf(
  typed: string,
  title: string,
  keywords: string,
  words: readonly string[],
): number | null {
  const by = (name: string) => matchName({ name, project: null } satisfies Named, words);
  if (by(title) === "name") return fold(title).startsWith(fold(typed)) ? 0 : 1;
  if (by(`${title} ${keywords}`) === "name") return 2;
  return by(title) === "typo" ? 3 : null;
}

/** `#123`, or an issue's or PR's URL: a Workspace can be made from it. A bare number may be a file's. */
function workspaceFrom(typed: string, context: ActionContext): FoundCommand | null {
  const projectId = projectHere(context.router);
  if (!projectId || itemReference(typed) === null || /^\d+$/.test(typed)) return null;
  return {
    id: "workspace.newFrom",
    title: t("actions.titles.workspaceNewFrom", { item: typed }),
    run: () => {
      // The draft of the Project New Workspace opens in, then New Workspace itself.
      useNewWorkspaceStore
        .getState()
        .update(projectId, { tab: "anything", query: typed, picked: null });
      actionById("workspace.new")?.run(context);
    },
  };
}
