// What Code shows beside its tabs, one section at a time: Files, for a
// Workspace its Changes, and Search in Code. The right sidebar holds them on a wide screen
// (`right-sidebar.tsx`); on a phone they are the page the person comes from
// (`phone-workbench.tsx`). A Project's own code has no changes, so no section
// for them.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { ChevronsRight, Files, GitBranch, Search, type LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import { CodeSearchPanel } from "../files/code-search-panel.tsx";
import { FilesPanel } from "../files/files-panel.tsx";
import { ChangesPanel } from "../git/changes-panel.tsx";
import { useChangedCount } from "../git/git-query.ts";
import { useWorkbenchPlace, type WorkbenchPlace } from "./place.ts";
import { sideSections, type SideSection } from "./right-sidebar-store.ts";

const sections: Record<SideSection, { icon: LucideIcon; content: ComponentType }> = {
  files: { icon: Files, content: FilesPanel },
  changes: { icon: GitBranch, content: ChangesPanel },
  search: { icon: Search, content: CodeSearchPanel },
};

/** The section `place` shows when `asked` for one: a Project's own code has no Changes. */
export function sectionAt(place: WorkbenchPlace, asked: SideSection): SideSection {
  return asked === "changes" && !place.workspaceId ? "files" : asked;
}

export function SideSections({
  section,
  show,
  hide,
}: {
  section: SideSection;
  show: (section: SideSection) => void;
  /** Puts it away, where it stands beside the code. */
  hide?: () => void;
}) {
  const place = useWorkbenchPlace();
  const changed = useChangedCount(place.workspaceId) ?? 0;
  const Content = sections[section].content;
  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      {/* The sections go to a line of their own together, where the window's buttons take the room. */}
      <div
        {...(hide && { "data-window-drag": "", "data-beside-head": "" })}
        className={cn(
          "@container/sections flex shrink-0 flex-wrap items-center gap-x-1 px-2",
          !hide && "min-h-9.5 py-1",
        )}
      >
        {hide && (
          // As high as the top bar beside it, also where the sections aren't on this line.
          <div className="flex h-11.5 items-center">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("workbench.hideRight")}
              title={t("workbench.hideRight")}
              onClick={hide}
            >
              <ChevronsRight />
            </Button>
          </div>
        )}
        <div
          role="group"
          aria-label={t("workbench.show")}
          className="flex shrink-0 items-center gap-0.5"
        >
          {sideSections
            .filter((each) => sectionAt(place, each) === each)
            .map((each) => {
              const { icon: Icon } = sections[each];
              const count = each === "changes" ? changed : 0;
              return (
                <Button
                  key={each}
                  variant="section"
                  size="sm"
                  data-section={each}
                  aria-pressed={section === each}
                  onClick={() => show(each)}
                >
                  {/* As narrow as the sidebar starts, there is room for the words alone. */}
                  <Icon className="hidden @xs/sections:block" />
                  {t(`workbench.sections.${each}`)}
                  {count > 0 && <span className="font-normal">{count}</span>}
                </Button>
              );
            })}
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <Content />
      </div>
    </div>
  );
}
