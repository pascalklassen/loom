// The workbench below `md`: no docking, one column. Until the phone layout
// with its panel switcher arrives (plan step 8.17), the workspace tree sits
// behind a menu button and the column shows the panel the URL asks for (the
// Needs-you inbox), else the URL's tab, else the place's Agent panel, else the
// tree itself.

import { Button } from "@loom/ui/components/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@loom/ui/components/sheet";
import { Menu } from "lucide-react";
import { useState } from "react";
import { AgentPanel } from "./agent-panel.tsx";
import type { DockablePanel } from "../search.ts";
import { tabParams } from "./panel-kinds.ts";
import { panelComponents } from "./panels.tsx";
import type { WorkbenchPlace } from "./place.ts";
import { TopBar } from "./top-bar.tsx";
import { WorkspaceTree } from "./workspace-tree.tsx";

export function PhoneWorkbench({
  place,
  tab,
  panel,
}: {
  place: WorkbenchPlace;
  tab: string | undefined;
  panel: DockablePanel | undefined;
}) {
  const [treeOpen, setTreeOpen] = useState(false);
  const Panel = panel && panelComponents[panel];
  const params = tab ? tabParams(tab) : undefined;
  const Tab = params && panelComponents[params.kind];

  const menu = (
    <Sheet open={treeOpen} onOpenChange={setTreeOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon-lg" aria-label="Workspaces">
          <Menu />
        </Button>
      </SheetTrigger>
      <SheetContent
        aria-describedby={undefined}
        // Following a link closes the drawer; the place opens behind it.
        onClick={(event) => {
          if ((event.target as Element).closest("a")) setTreeOpen(false);
        }}
      >
        <SheetTitle>Workspaces</SheetTitle>
        <WorkspaceTree />
      </SheetContent>
    </Sheet>
  );

  return (
    <div className="flex h-svh flex-col overflow-hidden bg-background">
      <TopBar place={place} menu={menu} />
      <main aria-label="Workbench" className="min-h-0 flex-1 overflow-auto">
        {Panel && panel ? (
          <Panel params={{ kind: panel }} />
        ) : Tab && params ? (
          <Tab params={params} />
        ) : place.projectId ? (
          <AgentPanel />
        ) : (
          <WorkspaceTree />
        )}
      </main>
    </div>
  );
}
