// The panel registry: the component each panel kind renders. dockview knows
// every kind by name, so a layout saved by a build with more kinds still
// opens; a kind without a component here says so in its panel.
//
// To add a kind (a later step's tab or tool): declare it in the contract's
// `panelKind`, place it in `panel-kinds.ts`, and give it a component here.

import type { PanelKind, PanelParams } from "@loom/contract";
import {
  DockviewGroupPanel,
  type IDockviewPanelProps,
  type IWatermarkPanelProps,
} from "dockview-react";
import { useEffect, useMemo, useState, type ComponentType, type FunctionComponent } from "react";
import { EditorHostContext, type OnHostChange } from "../code/editor-layout.ts";
import { DoctorPage } from "../doctor/doctor-page.tsx";
import { DraftDiffTab } from "../files/draft-diff-tab.tsx";
import { FileTab } from "../files/file-tab.tsx";
import { FilesPanel } from "../files/files-panel.tsx";
import { ImageTab } from "../files/image-tab.tsx";
import { MarkdownTab } from "../files/markdown-tab.tsx";
import { ChangesPanel } from "../git/changes-panel.tsx";
import { CompareTab } from "../git/compare-tab.tsx";
import { DiffTab } from "../git/diff-tab.tsx";
import { InboxPanel } from "../needs-you/inbox-panel.tsx";
import { SettingsPage } from "../settings/settings-page.tsx";
import { AgentPanel } from "./agent-panel.tsx";
import { bottomGroupId } from "./dock.ts";
import { OverviewTab } from "./overview-tab.tsx";
import { panelKinds, panelParamsOf } from "./panel-kinds.ts";
import { ThreadTab } from "./thread-tab.tsx";
import { ThreadsPanel } from "./threads-panel.tsx";
import { WorkspaceTree } from "./workspace-tree.tsx";

/** What a panel's component gets: its own params; the place comes from context. */
export interface PanelProps {
  params: PanelParams;
  /**
   * Changes the panel's params, which the layout keeps (a markdown tab's
   * view, an image tab's zoom). Absent without docking (a phone): the panel
   * keeps such a choice itself.
   */
  setParams?: (change: Partial<PanelParams>) => void;
  /** Names the panel's tab, once it knows a better name than its kind's (a thread's title). */
  setTitle?: (title: string) => void;
  /** Whether the panel is the one its group shows, in the active group. */
  active?: boolean;
}

export const panelComponents: Partial<Record<PanelKind, ComponentType<PanelProps>>> = {
  workspaces: WorkspaceTree,
  files: FilesPanel,
  changes: ChangesPanel,
  file: FileTab,
  image: ImageTab,
  markdown: MarkdownTab,
  diff: DiffTab,
  compare: CompareTab,
  draft: DraftDiffTab,
  threads: ThreadsPanel,
  thread: ThreadTab,
  overview: OverviewTab,
  agent: AgentPanel,
  inbox: InboxPanel,
  settings: SettingsPage,
  doctor: DoctorPage,
};

/**
 * One host for every kind: it looks the component up, so dockview's names
 * never go stale. An editor inside lays itself out again when dockview
 * resizes the panel or moves it to another group.
 */
function PanelHost({ params, api }: IDockviewPanelProps) {
  const own = panelParamsOf(params);
  const Component = own && panelComponents[own.kind];
  const [active, setActive] = useState(api.isActive);
  useEffect(() => {
    setActive(api.isActive);
    const subscription = api.onDidActiveChange(({ isActive }) => setActive(isActive));
    return () => subscription.dispose();
  }, [api]);
  const setTitle = useMemo(() => (title: string) => api.setTitle(title), [api]);
  const onHostChange = useMemo<OnHostChange>(
    () => (listener) => {
      const subscriptions = [
        api.onDidDimensionsChange(listener),
        api.onDidGroupChange(listener),
        api.onDidLocationChange(listener),
        api.onDidVisibilityChange(listener),
      ];
      return () => subscriptions.forEach((subscription) => subscription.dispose());
    },
    [api],
  );
  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      <EditorHostContext value={onHostChange}>
        <div className="min-h-0 flex-1 overflow-auto">
          {Component ? (
            <Component
              params={own}
              setParams={(change) => api.updateParameters({ ...own, ...change })}
              setTitle={setTitle}
              active={active}
            />
          ) : (
            <p className="p-4 text-row text-muted-foreground">
              This panel isn't available in this version of Loom.
            </p>
          )}
        </div>
      </EditorHostContext>
    </div>
  );
}

/** dockview's components, one name per kind. */
export const dockComponents: Record<
  string,
  FunctionComponent<IDockviewPanelProps>
> = Object.fromEntries(Object.keys(panelKinds).map((kind) => [kind, PanelHost]));

/** What an empty group shows: the bottom group waits quietly for the terminal and Preview. */
export function EmptyGroup({ group }: IWatermarkPanelProps) {
  const bottom = group?.id === bottomGroupId;
  // dockview names a group's region after its active panel and leaves an empty one unnamed,
  // so two empty groups would be landmarks alike (axe's landmark-unique): name it by its area.
  // A panel added later renames the region.
  useEffect(() => {
    if (group instanceof DockviewGroupPanel && !group.activePanel) {
      group.element.setAttribute("aria-label", bottom ? "Bottom area" : "Main area");
    }
  }, [group, bottom]);
  if (bottom) return null;
  return (
    <div className="flex h-full items-center justify-center bg-background p-6">
      <p className="text-row text-muted-foreground">Nothing is open here.</p>
    </div>
  );
}
