// A markdown tab (docs/decisions/ui-and-editor.md, Markdown tabs): the file
// opens rendered, and its header turns it to the source in Monaco, where it is
// edited and saved like any file. A draft shows rendered too. Which view a tab
// shows is in its params (`view`), so the layout keeps it and a reopened tab
// shows it again; without docking (a phone) it is local UI state here, by
// checkout and path.

import { Button } from "@loom/ui/components/button";
import { create } from "zustand";
import { checkoutKey, checkoutOf } from "./files-query.ts";
import type { PanelProps } from "../workbench/panels.tsx";
import { useWorkbenchPlace } from "../workbench/place.ts";
import { CheckoutFile } from "./file-tab.tsx";

interface MarkdownViewState {
  /** Without docking: the markdown files shown as their source, by `<checkoutKey>/<path>`. */
  source: Record<string, boolean>;
  setSource(key: string, source: boolean): void;
}

export const useMarkdownView = create<MarkdownViewState>()((set) => ({
  source: {},
  setSource: (key, source) => set((state) => ({ source: { ...state.source, [key]: source } })),
}));

export function MarkdownTab({ params, setParams }: PanelProps) {
  const checkout = checkoutOf(useWorkbenchPlace());
  const key = checkout && params.path ? `${checkoutKey(checkout)}/${params.path}` : null;
  const local = useMarkdownView((state) => (key ? (state.source[key] ?? false) : false));
  const setLocal = useMarkdownView((state) => state.setSource);
  const source = setParams ? params.view === "source" : local;
  const setSource = (shown: string, next: boolean) =>
    setParams ? setParams({ view: next ? "source" : "rendered" }) : setLocal(shown, next);
  return (
    <div className="flex h-full min-h-0 flex-col">
      {key && (
        <div className="flex h-9 shrink-0 items-center gap-2 border-b px-3">
          <span className="min-w-0 truncate font-mono text-xs text-strong">{params.path}</span>
          <span className="flex-1" />
          <div role="group" aria-label="View" className="flex items-center">
            <Button
              variant="toggle"
              size="xs"
              aria-pressed={!source}
              onClick={() => setSource(key, false)}
            >
              Rendered
            </Button>
            <Button
              variant="toggle"
              size="xs"
              aria-pressed={source}
              onClick={() => setSource(key, true)}
            >
              Source
            </Button>
          </div>
        </div>
      )}
      <div className="min-h-0 flex-1">
        <CheckoutFile kind="markdown" path={params.path} rendered={!source} />
      </div>
    </div>
  );
}
