// Mod+K (Relay's palette): every place, the files and changes of the checkout
// the person is in, the panels, and every workbench command, searchable.

import { itemReference } from "@loom/contract";
import { Kbd } from "@loom/ui/components/kbd";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@loom/ui/components/command";
import { useParams, useRouter } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import {
  type Action,
  actionById,
  actionGroups,
  actions,
  newWorkspaceProject,
} from "../keyboard/actions.ts";
import { shortcutLabel } from "../keyboard/shortcut-label.ts";
import type { Keybindings } from "../keyboard/keyboard-router.ts";
import { useSessions } from "../chats/sessions-query.ts";
import { checkoutOf, useFileTree } from "../files/files-query.ts";
import { sidePaths, useCheckoutReadable, useReadableGitStatus } from "../git/git-query.ts";
import { useProjects } from "../projects/projects-query.ts";
import { useSettings } from "../settings/settings-query.ts";
import { useNewWorkspaceStore } from "../workspaces/new-workspace-store.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { useLayoutCommands } from "../workbench/layout-commands.ts";
import { useNamedLayouts } from "../workbench/layout-query.ts";
import { openPanelHere, openTab } from "../workbench/open-tab.ts";
import { fileTabOf, panelId, panelTitle } from "../workbench/panel-kinds.ts";
import type { WorkbenchPlace } from "../workbench/place.ts";
import { usePaletteStore } from "./palette-store.ts";
import { allPlaces } from "./places.ts";

/** How many files a search lists at most; typing more narrows them. */
export const filesShown = 50;

export function CommandPalette() {
  const open = usePaletteStore((state) => state.open);
  const setOpen = usePaletteStore((state) => state.setOpen);
  const router = useRouter();
  const projects = useProjects() ?? [];
  const sessions = useSessions() ?? [];
  const workspaces = useQuery(workspacesQuery).data ?? [];
  const keybindings = useSettings()?.keybindings ?? noOverrides;
  const params = useParams({ strict: false }) as { projectId?: string; workspaceId?: string };
  const here: WorkbenchPlace = {
    projectId: params.projectId ?? null,
    workspaceId: params.workspaceId ?? null,
    threadId: null,
  };
  const [search, setSearch] = useState("");
  // What the person chose, run once the palette has closed and focus is back,
  // so an action that moves focus (into a group, a dialog) keeps it there.
  const chosen = useRef<(() => void) | null>(null);

  const choose = (run: () => void) => {
    chosen.current = run;
    setOpen(false);
  };

  const available = (action: Action) =>
    open && (action.available ? action.available({ router }) : true);

  return (
    <CommandDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch("");
      }}
      onCloseAutoFocus={() => {
        const run = chosen.current;
        chosen.current = null;
        setSearch("");
        // After the dialog has put focus back where it was.
        if (run) queueMicrotask(run);
      }}
      title="Search places and actions"
      description="Type to filter; Enter goes there or runs it."
    >
      <Command>
        <CommandInput
          placeholder="Search places, files and actions"
          value={search}
          onValueChange={setSearch}
        />
        <CommandList>
          <CommandEmpty>Nothing matches.</CommandEmpty>
          <CommandGroup heading="Places">
            {allPlaces({ projects, sessions, workspaces }).map((place) => (
              <CommandItem
                key={place.id}
                value={place.id}
                keywords={[place.title, place.detail ?? "", ...(place.keywords ?? [])]}
                onSelect={() =>
                  choose(() =>
                    "tab" in place.link
                      ? openTab(router, place.link.tab)
                      : "panel" in place.link
                        ? openPanelHere(router, place.link.panel)
                        : void router.navigate(place.link),
                  )
                }
              >
                <span>{place.title}</span>
                {place.detail && (
                  <span className="text-row text-muted-foreground">{place.detail}</span>
                )}
                {place.shortcutOf && (
                  <Shortcut actionId={place.shortcutOf} overrides={keybindings} />
                )}
              </CommandItem>
            ))}
          </CommandGroup>
          {/* `#123` or an issue's or PR's URL: a Workspace can be made from it. */}
          {open && namesAnItem(search.trim()) && newWorkspaceProject(router) && (
            <CommandGroup heading="Workspaces">
              <CommandItem
                value={`New Workspace from ${search.trim()}`}
                keywords={[search.trim()]}
                onSelect={() =>
                  choose(() => {
                    // The draft of the Project New Workspace opens in, then New Workspace itself.
                    const projectId = newWorkspaceProject(router)!;
                    useNewWorkspaceStore
                      .getState()
                      .update(projectId, { tab: "anything", query: search.trim(), picked: null });
                    actionById("workspace.new")?.run({ router });
                  })
                }
              >
                <span className="truncate">New Workspace from {search.trim()}</span>
              </CommandItem>
            </CommandGroup>
          )}
          {/* A checkout's files are many: they're listed once the person types. */}
          {open && search.trim() !== "" && (
            <CheckoutEntries
              place={here}
              search={search.trim()}
              onOpen={(tab) => choose(() => openTab(router, tab))}
            />
          )}
          {actionGroups.map((group) => {
            const shown = actions.filter((action) => action.group === group && available(action));
            if (shown.length === 0) return null;
            return (
              <CommandGroup key={group} heading={group}>
                {shown.map((action) => {
                  const withheld = action.withheld?.({ router }) ?? null;
                  return (
                    <CommandItem
                      key={action.id}
                      value={action.id}
                      keywords={[action.title, ...(action.keywords ?? [])]}
                      disabled={withheld !== null}
                      onSelect={() => choose(() => action.run({ router }))}
                    >
                      <span>{action.title}</span>
                      {withheld && (
                        <span className="truncate text-row text-muted-foreground">{withheld}</span>
                      )}
                      <Shortcut actionId={action.id} overrides={keybindings} />
                    </CommandItem>
                  );
                })}
                {group === "Layout" && <NamedLayouts onRestore={(restore) => choose(restore)} />}
              </CommandGroup>
            );
          })}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}

const noOverrides: Keybindings = {};

/** Whether the search names a GitHub issue or PR: `#123`, or its URL; a bare number may be a file's. */
function namesAnItem(search: string): boolean {
  return itemReference(search) !== null && !/^\d+$/.test(search);
}

/**
 * The files of the checkout the person is in that match the search (its
 * letters in order, as the palette matches), and the changes of a
 * Workspace's files, each opening its tab.
 */
function CheckoutEntries({
  place,
  search,
  onOpen,
}: {
  place: WorkbenchPlace;
  search: string;
  onOpen: (tab: string) => void;
}) {
  const checkout = checkoutOf(place);
  // A Workspace's files are read once its Worktree can be; a Project's always.
  const readable = useCheckoutReadable(place.workspaceId);
  const paths = useFileTree(place.workspaceId && !readable ? null : checkout).data?.paths ?? [];
  const status = useReadableGitStatus(place.workspaceId).data;
  if (!checkout) return null;
  const matches = inOrder(search);
  const files = paths.filter(matches).slice(0, filesShown);
  const changed = [
    ...new Set([...sidePaths(status, "unstaged"), ...sidePaths(status, "staged")]),
  ].filter(matches);
  return (
    <>
      {files.length > 0 && (
        <CommandGroup heading="Files">
          {files.map((path) => {
            const tab = panelId(fileTabOf(path));
            return (
              <CommandItem key={tab} value={tab} keywords={[path]} onSelect={() => onOpen(tab)}>
                <span>{basename(path)}</span>
                {path.includes("/") && (
                  <span className="truncate text-row text-muted-foreground">{folderOf(path)}</span>
                )}
              </CommandItem>
            );
          })}
        </CommandGroup>
      )}
      {changed.length > 0 && (
        <CommandGroup heading="Changes">
          {changed.map((path) => {
            const params = { kind: "diff", path } as const;
            const tab = panelId(params);
            return (
              <CommandItem
                key={tab}
                value={tab}
                keywords={[path, "diff", "review", "changes"]}
                onSelect={() => onOpen(tab)}
              >
                <span>{panelTitle(params)}</span>
                {path.includes("/") && (
                  <span className="truncate text-row text-muted-foreground">{folderOf(path)}</span>
                )}
              </CommandItem>
            );
          })}
        </CommandGroup>
      )}
    </>
  );
}

/** "Restore the layout <name>" for each named layout, while a wide workbench shows. */
function NamedLayouts({ onRestore }: { onRestore: (restore: () => void) => void }) {
  const commands = useLayoutCommands((state) => state.commands);
  const named = useNamedLayouts() ?? [];
  if (!commands) return null;
  return named.map(({ name, layout }) => (
    <CommandItem
      key={name}
      value={`layout.restore:${name}`}
      keywords={[`Restore the layout ${name}`, "named layout", "arrangement"]}
      onSelect={() => onRestore(() => commands.restore(layout))}
    >
      <span>Restore the layout {name}</span>
    </CommandItem>
  ));
}

/** Whether a path holds the search's letters in order, ignoring case and spaces. */
function inOrder(search: string): (path: string) => boolean {
  const letters = search.toLowerCase().replaceAll(/\s+/g, "");
  return (path) => {
    const text = path.toLowerCase();
    let at = 0;
    for (const letter of letters) {
      at = text.indexOf(letter, at);
      if (at === -1) return false;
      at += 1;
    }
    return true;
  };
}

function basename(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

function folderOf(path: string): string {
  return path.slice(0, path.lastIndexOf("/"));
}

function Shortcut({ actionId, overrides }: { actionId: string; overrides: Keybindings }) {
  const label = shortcutLabel(actionId, overrides);
  return label ? (
    <CommandShortcut>
      <Kbd>{label}</Kbd>
    </CommandShortcut>
  ) : null;
}
