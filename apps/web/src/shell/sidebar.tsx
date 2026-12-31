// The sidebar: what is always one press away (New, Search, Home, All tasks, the Inbox), the
// Favourites, the tree of Projects, and the Trash and Settings, which stay at the
// bottom, under a hairline while more of the tree is below it. Beside the page in
// a wide window, in a drawer in a narrow one (`shell.tsx`).

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Kbd } from "@loom/ui/components/kbd";
import { cn } from "@loom/ui/lib/class-names";
import { Link, type NavigateOptions } from "@tanstack/react-router";
import {
  CalendarDays,
  ChevronsDownUp,
  ChevronsUpDown,
  FolderPlus,
  House,
  Inbox,
  ListTodo,
  Search,
  Settings,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useInboxCount } from "../backups/backups-query.ts";
import { useDailyNotes, useTodaysLink } from "../daily-notes/daily-notes-query.ts";
import { shortcutLabel } from "../keyboard/shortcut-label.ts";
import { usePaletteStore } from "../palette/palette-store.ts";
import { useSettings } from "../settings/settings-query.ts";
import { allTasksLink, homeLink, inboxLink, settingsLink, trashLink } from "./links.ts";
import { NewMenu } from "./new-menu.tsx";
import { useNew } from "./new-store.ts";
import { useSidebar } from "./sidebar-store.ts";
import { step, useTrail } from "./trail.ts";
import { useTreeNodes } from "./tree-nodes.tsx";
import { useHasTabs } from "./window-tabs.ts";
import { DraggedAmongTrees, Tree, type TreeNode } from "./tree.tsx";

export function Sidebar() {
  const nodes = useTreeNodes();
  const todaysId = useDailyNotes()?.todaysId;
  const todays = todaysId ? step.page(todaysId) : step.today;
  const trail = useTrail();
  const hasTabs = useHasTabs();
  const tree = useRef<HTMLDivElement>(null);
  const treeEnd = useRef<HTMLSpanElement>(null);
  const more = useOutOfView(treeEnd, tree);
  const count = useInboxCount();
  const setSearching = usePaletteStore((state) => state.setOpen);
  const searchChip = shortcutLabel("palette.toggle", useSettings()?.keybindings);
  return (
    <nav
      aria-label={t("shell.sidebar")}
      className="flex h-full min-h-0 flex-col bg-sidebar text-sidebar-foreground"
    >
      {/* Level with the line of tabs or the top bar; on Windows it moves the window too. */}
      <div
        data-window-drag
        className={cn(
          "flex shrink-0 items-center justify-between pr-2 pl-4",
          hasTabs ? "min-h-10" : "min-h-11.5",
        )}
      >
        <span className="text-chat font-semibold text-strong">Loom</span>
        <NewMenu />
      </div>
      <div className="flex shrink-0 flex-col gap-px px-2">
        <button type="button" className={rowClasses} onClick={() => setSearching(true)}>
          <Search aria-hidden />
          <span className="min-w-0 flex-1 truncate text-left">{t("search.title")}</span>
          {searchChip && (
            <span className="touch:hidden">
              <Kbd>{searchChip}</Kbd>
            </span>
          )}
        </button>
        <SidebarLink
          link={homeLink}
          step={step.home}
          over={step.allProjects}
          icon={<House aria-hidden />}
        >
          {t("places.home")}
        </SidebarLink>
        <SidebarLink
          link={useTodaysLink()}
          step={todays}
          over={step.today}
          icon={<CalendarDays aria-hidden />}
        >
          {t("places.today")}
        </SidebarLink>
        <SidebarLink link={allTasksLink} step={step.allTasks} icon={<ListTodo aria-hidden />}>
          {t("places.allTasks")}
        </SidebarLink>
        <SidebarLink link={inboxLink} step={step.inbox} icon={<Inbox aria-hidden />}>
          {t("places.inbox")}
          {count !== undefined && count > 0 && (
            <>
              <span className="sr-only"> {t("shell.waiting", { count })}</span>
              <span
                aria-hidden
                className="ml-auto px-1.5 text-2xs text-muted-foreground tabular-nums"
              >
                {count}
              </span>
            </>
          )}
        </SidebarLink>
      </div>
      <div
        ref={tree}
        className="min-h-0 flex-1 scroll-room-2 scroll-py-8 overflow-y-auto pt-4 pb-4 pl-2"
      >
        <DraggedAmongTrees>
          {nodes && nodes.favourites.length > 0 && (
            <div className="pb-4">
              <h2 className={cn(groupTitle, "flex min-h-6.5 items-center pl-2")}>
                {t("shell.favorites")}
              </h2>
              {/* Marked for the place itself alone; the tree has the nearest row to it. */}
              <Tree name="favorites" nodes={nodes.favourites} trail={trail.slice(-1)} />
            </div>
          )}
          <ProjectsHead nodes={nodes?.projects ?? []} />
          {nodes === undefined ? (
            <p aria-busy="true" className="px-2 text-row text-muted-foreground">
              {t("shell.loadingProjects")}
            </p>
          ) : nodes.projects.length === 0 ? (
            <p className="px-2 text-row text-muted-foreground">{t("shell.noProjects")}</p>
          ) : (
            // Today's note is marked once, at Today.
            <Tree
              name="projects"
              nodes={nodes.projects}
              trail={trail.includes(todays) ? nowhere : trail}
            />
          )}
        </DraggedAmongTrees>
        <span ref={treeEnd} aria-hidden className="block h-px" />
      </div>
      <div
        data-more={more || undefined}
        className="flex shrink-0 flex-col gap-px border-t border-transparent px-2 pt-1 pb-2 data-more:border-border"
      >
        <SidebarLink link={trashLink} step={step.trash} icon={<Trash2 aria-hidden />}>
          {t("places.trash")}
        </SidebarLink>
        <SidebarLink link={settingsLink} step={step.settings} icon={<Settings aria-hidden />}>
          {t("places.settings")}
        </SidebarLink>
      </div>
    </nav>
  );
}

/** Whether `end`, the last thing in what scrolls, is scrolled out of `view`. */
function useOutOfView(end: RefObject<Element | null>, view: RefObject<Element | null>): boolean {
  const [out, setOut] = useState(false);
  useEffect(() => {
    if (!end.current) return;
    const observer = new IntersectionObserver(([entry]) => entry && setOut(!entry.isIntersecting), {
      root: view.current,
    });
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [end, view]);
  return out;
}

const nowhere: readonly string[] = [];

const groupTitle = "text-2xs font-medium text-muted-foreground";

const rowClasses =
  "flex h-row w-full items-center gap-2 rounded-lg px-2 text-row outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring data-marked:chosen-row [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground";

function SidebarLink({
  link,
  step: own,
  over,
  icon,
  children,
}: {
  link: NavigateOptions;
  /** Its step in the trail; it is marked for the places under it too. */
  step: string;
  /** Another step whose places it is marked for: they have no row of their own. */
  over?: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  const trail = useTrail();
  const marked = trail.includes(own) || (over !== undefined && trail.includes(over));
  return (
    <Link
      {...link}
      activeOptions={{ exact: true, includeSearch: false }}
      aria-current={marked && trail.at(-1) !== own ? "true" : undefined}
      data-marked={marked || undefined}
      className={rowClasses}
    >
      {icon}
      {children}
    </Link>
  );
}

/** Over the tree: what it holds, folding all of it, and adding a Project. */
function ProjectsHead({ nodes }: { nodes: TreeNode[] }) {
  const unfolded = useSidebar((state) => state.unfolded);
  const setUnfolded = useSidebar((state) => state.setUnfolded);
  const setAddingProject = useNew((state) => state.setAddingProject);
  const allFolded = nodes.every((node) => !(unfolded[node.key] ?? node.unfoldedAtFirst));
  return (
    <div className="group/head flex min-h-6.5 items-center pr-1 pl-2 touch:pr-0">
      <h2 className={cn(groupTitle, "flex-1")}>{t("shell.projects")}</h2>
      <span
        className={cn(
          "flex opacity-0 group-focus-within/head:opacity-100 group-hover/head:opacity-100 touch:opacity-100",
          // With no Project yet, adding one is what there is to do.
          nodes.length === 0 && "opacity-100",
        )}
      >
        {nodes.length > 0 && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={allFolded ? t("shell.expandAll") : t("shell.collapseAll")}
            onClick={() =>
              setUnfolded(
                nodes.map((node) => node.key),
                allFolded,
              )
            }
          >
            {allFolded ? <ChevronsUpDown /> : <ChevronsDownUp />}
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={t("projects.new")}
          onClick={() => setAddingProject(true)}
        >
          <FolderPlus />
        </Button>
      </span>
    </div>
  );
}
