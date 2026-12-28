// The workbench below `md` (docs/STYLEGUIDE.md, Small screens): no docking, one
// panel at a time, and a switcher at the bottom between Files, Changes and the
// active tab. The address says which shows: the panel `?panel=` names, else the
// active tab, else Files. Nothing drags; menus do what drags do. The layout the
// server keeps for a Workspace is left alone, for a wide screen.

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
import { Ellipsis, FileText, Files, GitBranch } from "lucide-react";
import type { ReactNode } from "react";
import { tabChipOf } from "../chats/context-drop.ts";
import { addToAgentContext } from "./agent-context.ts";
import { useCloseTabOf } from "./close-tabs.tsx";
import type { LeftPanel } from "./dock.ts";
import { editsFile, panelTitle, tabParams, type CodeParams } from "./panel-kinds.ts";
import { panelComponents } from "./panels.tsx";
import { useWorkbenchPlace } from "./place.ts";

/** The panels the switcher offers, in its order; the active tab comes last. */
const switched: { panel: LeftPanel; label: string; icon: ReactNode }[] = [
  { panel: "files", label: "Files", icon: <Files /> },
  { panel: "changes", label: "Changes", icon: <GitBranch /> },
];

export function PhoneWorkbench({
  tab,
  panel,
}: {
  tab: string | undefined;
  /** The panel the address names (`?panel=changes`). */
  panel: LeftPanel | undefined;
}) {
  const navigate = useNavigate();
  const params = tab ? tabParams(tab) : undefined;
  /** What shows: a panel, or the active tab (null). */
  const shown = panel ?? (params ? null : "files");
  const Panel = panelComponents[shown ?? "files"];

  /** Shows a panel, or the tab (null); each is a step Back undoes. */
  const show = (next: LeftPanel | null) => {
    if (next === shown) return;
    void navigate({
      to: ".",
      search: (prev: Record<string, unknown>) => ({ ...prev, panel: next ?? undefined }),
    });
  };

  return (
    <section aria-label="Code" className="flex h-full min-h-0 flex-col bg-chrome">
      <div className="min-h-0 flex-1 bg-background text-foreground">
        {shown === null && params ? (
          <PhoneTab key={tab} params={params} />
        ) : (
          <div className="h-full min-h-0 overflow-auto">
            <Panel params={{ kind: shown ?? "files" }} />
          </div>
        )}
      </div>
      <nav aria-label="Panels" className="flex shrink-0 border-t bg-chrome">
        {switched.map(({ panel: each, label, icon }) => (
          <Button
            key={each}
            variant="switcher"
            size="switcher"
            className="flex-1"
            aria-current={shown === each ? "true" : undefined}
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
            aria-current={shown === null ? "true" : undefined}
            onClick={() => show(null)}
          >
            <FileText />
            <span className="max-w-full truncate">{panelTitle(params)}</span>
          </Button>
        )}
      </nav>
    </section>
  );
}

/** The active tab, under a bar with its name and its menu. */
function PhoneTab({ params }: { params: CodeParams }) {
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
        <Tab params={params} />
      </div>
    </div>
  );
}

/**
 * The tab's menu on a phone: what dragging the tab does on a wide screen
 * (onto the composer), and Close, which asks first when its file has a draft.
 */
function TabMenu({ params }: { params: CodeParams }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { workspaceId } = useWorkbenchPlace();
  const closeTabOf = useCloseTabOf();
  const chip = tabChipOf(params, queryClient, workspaceId);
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
