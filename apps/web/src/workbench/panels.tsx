// The panel registry: the component each panel kind renders. dockview knows
// every kind by name, so a layout saved by a build with more kinds still
// opens; a kind without a component here says so in its panel.
//
// To add a kind (a later step's tab): declare it in the contract's
// `panelKind`, list it in `panel-kinds.ts`, and give it a component here.

import type { IDockviewPanelProps } from "dockview-react";
import { useMemo, type ComponentType, type FunctionComponent } from "react";
import { EditorHostContext, type OnHostChange } from "../code/editor-layout.ts";
import { DraftDiffTab } from "../files/draft-diff-tab.tsx";
import { FileTab } from "../files/file-tab.tsx";
import { ImageTab } from "../files/image-tab.tsx";
import { MarkdownTab } from "../files/markdown-tab.tsx";
import { CompareTab } from "../git/compare-tab.tsx";
import { DiffTab } from "../git/diff-tab.tsx";
import { panelParamsOf, storedKinds, type CodeKind, type CodeParams } from "./panel-kinds.ts";

/** What a panel's component gets: its own params; the place comes from context. */
export interface PanelProps {
  params: CodeParams;
  /**
   * Changes the panel's params, which the layout keeps (a markdown tab's
   * view, an image tab's zoom). Absent without docking (a phone): the panel
   * keeps such a choice itself.
   */
  setParams?: (change: Partial<CodeParams>) => void;
}

export const panelComponents: Record<CodeKind, ComponentType<PanelProps>> = {
  file: FileTab,
  image: ImageTab,
  markdown: MarkdownTab,
  diff: DiffTab,
  compare: CompareTab,
  draft: DraftDiffTab,
};

/**
 * One host for every kind: it looks the component up, so dockview's names
 * never go stale. An editor inside lays itself out again when dockview
 * resizes the panel or moves it to another group.
 */
function PanelHost({ params, api }: IDockviewPanelProps) {
  const own = panelParamsOf(params);
  const Component = own && panelComponents[own.kind];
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

/** dockview's components, one name per kind a stored layout may hold: an unknown one wouldn't open. */
export const dockComponents: Record<
  string,
  FunctionComponent<IDockviewPanelProps>
> = Object.fromEntries(storedKinds.map((kind) => [kind, PanelHost]));

/** What shows while no tab is open. */
export function NothingOpen() {
  return (
    <div className="flex h-full items-center justify-center bg-background p-6">
      <p className="text-row text-muted-foreground">No file is open. Choose one under Files.</p>
    </div>
  );
}
