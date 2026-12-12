// The workbench below `md` (plan step 8.17, docs/STYLEGUIDE.md, Small
// screens): no docking, one panel at a time, and a switcher at the bottom
// between Workspaces, Files, Changes, Agent and the active tab. The URL says
// which shows (docs/decisions/frontend-state.md): the panel `?panel=` names,
// else the active tab, else the place's Agent panel, or the workspace tree
// with nothing chosen. Nothing drags; menus do what drags do. The layout the
// server keeps for a Workspace is left alone, for a wide screen.

import type { PanelParams } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Ellipsis, FileText, Files, FolderTree, GitBranch, MessageSquare } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { useComposerStore } from "../chats/composer-store.ts";
import { chipOfTab } from "../chats/context-chips.ts";
import { diffSideOf } from "../chats/context-drop.ts";
import type { DockablePanel } from "../search.ts";
import { addToAgentContext } from "./agent-context.ts";
import { ClosePrompt, useCloseTabOf } from "./close-tabs.tsx";
import { editsFile, panelTitle, tabParams } from "./panel-kinds.ts";
import { panelComponents } from "./panels.tsx";
import { useWorkbenchPlace, type WorkbenchPlace } from "./place.ts";
import { TopBar } from "./top-bar.tsx";

/** What the phone shows: one dockable panel, or the active tab. */
type Shown = { panel: DockablePanel } | { tab: PanelParams };

/** The panels the switcher offers, in its order; the active tab comes last. */
const switched: { panel: DockablePanel; label: string; icon: ReactNode }[] = [
  { panel: "workspaces", label: "Workspaces", icon: <FolderTree /> },
  { panel: "files", label: "Files", icon: <Files /> },
  { panel: "changes", label: "Changes", icon: <GitBranch /> },
  { panel: "agent", label: "Agent", icon: <MessageSquare /> },
];

/** The URL's panel, else its tab, else the place's Agent panel, else the workspace tree. */
function shownBy(
  place: WorkbenchPlace,
  tab: PanelParams | undefined,
  panel?: DockablePanel,
): Shown {
  if (panel) return { panel };
  if (tab) return { tab };
  return { panel: place.projectId ? "agent" : "workspaces" };
}

export function PhoneWorkbench({
  place,
  tab,
  panel,
}: {
  place: WorkbenchPlace;
  tab: string | undefined;
  /** A dockable panel the URL names (`?panel=files`). */
  panel: DockablePanel | undefined;
}) {
  const navigate = useNavigate();
  const params = tab ? tabParams(tab) : undefined;
  const shown = shownBy(place, params, panel);
  const shownPanel = "panel" in shown ? shown.panel : null;

  /** Shows a panel, or the tab (null); each is a step Back undoes. */
  const show = (next: DockablePanel | null) => {
    if (next === shownPanel) return;
    void navigate({
      to: ".",
      search: (prev: Record<string, unknown>) => ({ ...prev, panel: next ?? undefined }),
    });
  };

  // Context added by a menu waits for the Agent panel's composer, which mounts once it shows.
  const latestShow = useRef(show);
  useEffect(() => {
    latestShow.current = show;
  });
  useEffect(
    () =>
      useComposerStore.subscribe((state, before) => {
        if (state.waiting.length > before.waiting.length) latestShow.current("agent");
      }),
    [],
  );

  return (
    <div className="flex h-svh flex-col overflow-hidden bg-chrome">
      <TopBar place={place} />
      <main aria-label="Workbench" className="min-h-0 flex-1 bg-background text-foreground">
        {"tab" in shown ? (
          <PhoneTab key={tab} params={shown.tab} />
        ) : (
          <PhonePanel panel={shown.panel} />
        )}
      </main>
      <nav aria-label="Panels" className="flex shrink-0 border-t bg-chrome">
        {switched.map(({ panel: each, label, icon }) => (
          <Button
            key={each}
            variant="switcher"
            size="switcher"
            className="flex-1"
            aria-current={shownPanel === each ? "true" : undefined}
            onClick={() => show(each)}
          >
            {icon}
            <span className="max-w-full truncate">{label}</span>
          </Button>
        ))}
        {params && (
          <Button
            variant="switcher"
            size="switcher"
            className="flex-1"
            aria-current={"tab" in shown ? "true" : undefined}
            onClick={() => show(null)}
          >
            <FileText />
            <span className="max-w-full truncate">{panelTitle(params)}</span>
          </Button>
        )}
      </nav>
      <ClosePrompt />
    </div>
  );
}

function PhonePanel({ panel }: { panel: DockablePanel }) {
  const Panel = panelComponents[panel];
  return (
    <div className="h-full min-h-0 overflow-auto">
      {Panel ? <Panel params={{ kind: panel }} /> : <Unavailable />}
    </div>
  );
}

/** The active tab, under a bar with its name and its menu. */
function PhoneTab({ params }: { params: PanelParams }) {
  const Tab = panelComponents[params.kind];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b bg-tab-strip pr-1 pl-3 text-tab-strip-foreground">
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-strong">
          {params.path ?? panelTitle(params)}
        </span>
        <TabMenu params={params} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {Tab ? <Tab params={params} /> : <Unavailable />}
      </div>
    </div>
  );
}

/**
 * The tab's menu on a phone: what dragging the tab does on a wide screen
 * (onto the composer), and Close, which asks first when its file has a draft.
 */
function TabMenu({ params }: { params: PanelParams }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { workspaceId } = useWorkbenchPlace();
  const closeTabOf = useCloseTabOf();
  const chip = chipOfTab(params, diffSideOf(queryClient, workspaceId));
  const close = async () => {
    if (!(await closeTabOf(editsFile(params.kind) ? (params.path ?? null) : null))) return;
    void navigate({
      to: ".",
      search: (prev: Record<string, unknown>) => ({ ...prev, tab: undefined }),
      replace: true,
    });
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-thumb" aria-label="Tab menu">
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label="Tab menu">
        {chip && (
          <>
            <DropdownMenuItem onSelect={() => addToAgentContext([chip])}>
              Add to agent context
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onSelect={() => void close()}>Close tab</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Unavailable() {
  return (
    <p className="p-4 text-row text-muted-foreground">
      This panel isn't available in this version of Loom.
    </p>
  );
}
