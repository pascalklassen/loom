// What Code shows beside its tabs, one section at a time: Files, for a
// Workspace its Changes, and Search in Code. The right sidebar holds them on a wide screen
// (`right-sidebar.tsx`); on a phone they are the page the person comes from
// (`phone-workbench.tsx`). A Project's own code has no changes, so no section
// for them.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Files, GitBranch, Search, type LucideIcon } from "lucide-react";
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
}: {
  section: SideSection;
  show: (section: SideSection) => void;
}) {
  const place = useWorkbenchPlace();
  const changed = useChangedCount(place.workspaceId) ?? 0;
  const Content = sections[section].content;
  return (
    <div className="flex h-full min-h-0 flex-col bg-sidebar text-sidebar-foreground">
      <div
        role="group"
        aria-label={t("workbench.show")}
        className="@container/sections flex min-h-9.5 shrink-0 flex-wrap items-center gap-0.5 px-2 py-1"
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
      <div className="min-h-0 flex-1">
        <Content />
      </div>
    </div>
  );
}
