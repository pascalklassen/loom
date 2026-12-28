// The workbench's top bar (Relay). In the desktop window on Windows it is also
// the title bar: it moves the window, and the window's own buttons sit over
// its right end (data-title-bar in globals.css, and title-bar.ts).
// - The wide workbench, beside its rails: the wordmark, the application menu
//   in the desktop window, the breadcrumb, Back and Forward; the palette at
//   the window's centre; then the bottom area's toggle and the layout menu.
//   Needs you, Doctor and Settings are on the right rail (`rails.tsx`).
// - A phone: the same start, the palette, then Needs you (the inbox, with its
//   count), Doctor and Settings.

import type { Project, Workspace } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { Kbd } from "@loom/ui/components/kbd";
import { cn } from "@loom/ui/lib/class-names";
import { Link, useCanGoBack, useRouter } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Ellipsis,
  Inbox,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Search,
  Settings,
  Stethoscope,
} from "lucide-react";
import { useRef, type ReactNode } from "react";
import { useNeedsYouCount } from "../chats/sessions-query.ts";
import { host } from "../host.ts";
import { shortcutLabel } from "../keyboard/shortcut-label.ts";
import { usePaletteStore } from "../palette/palette-store.ts";
import { useProjects } from "../projects/projects-query.ts";
import { useSettings } from "../settings/settings-query.ts";
import { useWorkspace } from "../workspaces/workspaces-query.ts";
import { openPanelHere, openTab } from "./open-tab.ts";
import type { ToggledArea } from "./layout-commands.ts";
import type { WorkbenchPlace } from "./place.ts";
import { useNeedsYouAnnouncement } from "./rails.tsx";
import { useTitleBarLook } from "./title-bar.ts";

export type { ToggledArea };

export interface AreaToggles {
  shown: Record<ToggledArea, boolean>;
  toggle: (area: ToggledArea) => void;
  /** The areas the bar toggles; the rails toggle the left and right ones themselves. */
  which?: readonly ToggledArea[];
}

const areaToggles: { area: ToggledArea; label: string; icon: ReactNode }[] = [
  { area: "left", label: "Left area", icon: <PanelLeft /> },
  { area: "bottom", label: "Bottom area", icon: <PanelBottom /> },
  { area: "right", label: "Right area", icon: <PanelRight /> },
];

export function TopBar({
  place,
  areas,
  layoutMenu,
  railed = false,
}: {
  place: WorkbenchPlace;
  /** The area toggles; left out where there are no areas (a phone, an older page). */
  areas?: AreaToggles;
  /** The layout menu, last; left out where nothing docks. */
  layoutMenu?: ReactNode;
  /** Beside the rails, which hold Needs you, Doctor and Settings: the wide workbench. */
  railed?: boolean;
}) {
  const bar = useRef<HTMLElement>(null);
  useTitleBarLook(bar);
  const start = (
    <>
      <Link
        to="/"
        className="flex items-center rounded-lg px-2 text-row font-semibold text-strong outline-none focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11"
      >
        Loom
      </Link>
      {host.titleBar && <AppMenuButton showAppMenu={host.titleBar.showAppMenu} />}
      <Breadcrumb place={place} />
    </>
  );
  const end = (
    <>
      {areas && <AreaToggleGroup areas={areas} />}
      {layoutMenu}
    </>
  );

  if (railed) {
    return (
      // Three columns, the sides the same width: the middle one holds only the
      // palette, so it sits at the window's centre; the breadcrumb shortens first.
      <header
        ref={bar}
        data-title-bar
        data-centred
        className="grid h-12 shrink-0 grid-cols-[minmax(0,1fr)_minmax(0,28rem)_minmax(0,1fr)] items-center gap-2 border-b bg-chrome px-2 text-chrome-foreground"
      >
        <div className="flex min-w-0 items-center gap-2">
          {start}
          <span className="ml-auto" />
          <BackForward />
        </div>
        <PaletteField />
        <div className="flex min-w-0 items-center justify-end gap-2">
          {end}
          <span aria-hidden data-window-buttons-room />
        </div>
      </header>
    );
  }
  return (
    <header
      ref={bar}
      data-title-bar
      className="flex h-12 shrink-0 items-center gap-2 border-b bg-chrome px-2 text-chrome-foreground"
    >
      {start}
      <div className="flex min-w-0 flex-1 items-center justify-center gap-1">
        <BackForward />
        <PaletteField className="hidden max-w-md md:inline-flex" />
        <PaletteIcon />
      </div>
      <PlaceButtons />
      {end}
    </header>
  );
}

function BackForward() {
  const router = useRouter();
  const canGoBack = useCanGoBack();
  return (
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Back"
        disabled={!canGoBack}
        onClick={() => router.history.back()}
      >
        <ArrowLeft />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Forward"
        onClick={() => router.history.forward()}
      >
        <ArrowRight />
      </Button>
    </div>
  );
}

/** The palette, drawn as a search field. */
function PaletteField({ className }: { className?: string }) {
  const setPaletteOpen = usePaletteStore((state) => state.setOpen);
  const keybindings = useSettings()?.keybindings;
  const paletteChip = shortcutLabel("palette.toggle", keybindings);
  return (
    <Button
      variant="search"
      size="sm"
      className={cn("w-full min-w-0", className)}
      onClick={() => setPaletteOpen(true)}
    >
      <Search />
      <span className="min-w-0 flex-1 truncate text-left">Search or run a command</span>
      {paletteChip && <Kbd>{paletteChip}</Kbd>}
    </Button>
  );
}

/** The palette as an icon, where a phone has no room for the field. */
function PaletteIcon() {
  const setPaletteOpen = usePaletteStore((state) => state.setOpen);
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="md:hidden"
      aria-label="Search or run a command"
      onClick={() => setPaletteOpen(true)}
    >
      <Search />
    </Button>
  );
}

/** A phone's Needs you, Doctor and Settings; the wide workbench has them on its right rail. */
function PlaceButtons() {
  const router = useRouter();
  return (
    <>
      <NeedsYouButton />
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Doctor"
        onClick={() => openTab(router, "doctor")}
      >
        <Stethoscope />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Settings"
        onClick={() => openTab(router, "settings")}
      >
        <Settings />
      </Button>
    </>
  );
}

function AreaToggleGroup({ areas }: { areas: AreaToggles }) {
  const which = areas.which ?? areaToggles.map(({ area }) => area);
  return (
    <div role="group" aria-label="Areas" className="flex items-center">
      {areaToggles
        .filter(({ area }) => which.includes(area))
        .map(({ area, label, icon }) => (
          <Button
            key={area}
            variant="toggle"
            size="icon-sm"
            aria-label={label}
            aria-pressed={areas.shown[area]}
            onClick={() => areas.toggle(area)}
          >
            {icon}
          </Button>
        ))}
    </div>
  );
}

/**
 * The title bar of a page without the workbench (an unknown address) in the
 * desktop window, so the window still moves and its menu still opens there.
 * Nothing in a browser.
 */
export function WindowTitleBar() {
  const bar = useRef<HTMLElement>(null);
  useTitleBarLook(bar);
  if (!host.titleBar) return null;
  return (
    <header
      ref={bar}
      data-title-bar
      className="flex h-12 shrink-0 items-center gap-2 border-b bg-chrome px-2 text-chrome-foreground"
    >
      <Link
        to="/"
        className="flex items-center rounded-lg px-2 text-row font-semibold text-strong outline-none focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11"
      >
        Loom
      </Link>
      <AppMenuButton showAppMenu={host.titleBar.showAppMenu} />
    </header>
  );
}

/**
 * File, Edit, View and Window, which a window with its own title bar shows in
 * a menu bar: the application menu itself, opened under the button.
 */
function AppMenuButton({
  showAppMenu,
}: {
  showAppMenu: (at: { x: number; y: number }) => unknown;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Application menu"
      onClick={(event) => {
        const { left, bottom } = event.currentTarget.getBoundingClientRect();
        void showAppMenu({ x: left, y: bottom });
      }}
    >
      <Ellipsis />
    </Button>
  );
}

/** Project › Workspace: which checkout the workbench shows. */
function Breadcrumb({ place }: { place: WorkbenchPlace }) {
  const project = useProjects()?.find((candidate) => candidate.id === place.projectId);
  const workspace = useWorkspace(place.workspaceId ?? "");
  if (!project) return null;
  return (
    <nav aria-label="Breadcrumb" className="min-w-0 shrink">
      <ol className="flex min-w-0 items-center gap-1 text-xs">
        <li className="min-w-0 truncate">
          <ProjectCrumb project={project} current={!place.workspaceId} />
        </li>
        {place.workspaceId && (
          <>
            <li aria-hidden className="text-muted-foreground">
              <ChevronRight className="size-3.5" />
            </li>
            <li className="min-w-0 truncate">
              <WorkspaceCrumb workspace={workspace} />
            </li>
          </>
        )}
      </ol>
    </nav>
  );
}

function ProjectCrumb({ project, current }: { project: Project; current: boolean }) {
  return current ? (
    <span aria-current="page" className="font-medium text-strong">
      {project.name}
    </span>
  ) : (
    <Link
      to="/projects/$projectId"
      params={{ projectId: project.id }}
      // A way back from the Workspace, not the current page, as TanStack
      // would mark it on the Project's child routes.
      activeOptions={{ exact: true }}
      className="rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      {project.name}
    </Link>
  );
}

function WorkspaceCrumb({ workspace }: { workspace: Workspace | undefined }) {
  return (
    <span aria-current="page" className="font-medium text-strong">
      {workspace?.title ?? "Workspace"}
    </span>
  );
}

/**
 * Opens the Needs-you inbox. Its badge counts the Sessions waiting on the
 * person; the count is in the button's name, and a change of it is announced.
 */
function NeedsYouButton() {
  const router = useRouter();
  const count = useNeedsYouCount();
  const announcement = useNeedsYouAnnouncement(count);
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => openPanelHere(router, "inbox")}>
        <Inbox />
        <span className="sr-only">Needs you</span>
        {count !== undefined && count > 0 && (
          <>
            <span
              aria-hidden
              className="min-w-5 rounded-full bg-primary px-1.5 text-center text-2xs font-medium text-primary-foreground"
            >
              {count}
            </span>
            <span className="sr-only">({count} waiting)</span>
          </>
        )}
      </Button>
      <span role="status" className="sr-only">
        {announcement}
      </span>
    </>
  );
}
