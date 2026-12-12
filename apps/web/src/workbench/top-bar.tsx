// The workbench's top bar (Relay): the wordmark and the breadcrumb, Back and
// Forward, the palette, then Needs you (the inbox panel, with its count),
// Doctor, Settings, the area toggles and the layout menu.

import type { Project, Workspace } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { Kbd } from "@loom/ui/components/kbd";
import { Link, useCanGoBack, useRouter } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Inbox,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Search,
  Settings,
  Stethoscope,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { useNeedsYouCount } from "../chats/sessions-query.ts";
import { shortcutLabel } from "../keyboard/shortcut-label.ts";
import { usePaletteStore } from "../palette/palette-store.ts";
import { useProjects } from "../projects/projects-query.ts";
import { useSettings } from "../settings/settings-query.ts";
import { useWorkspace } from "../workspaces/workspaces-query.ts";
import { openPanelHere, openTab } from "./open-tab.ts";
import type { ToggledArea } from "./layout-commands.ts";
import type { WorkbenchPlace } from "./place.ts";

export type { ToggledArea };

export interface AreaToggles {
  shown: Record<ToggledArea, boolean>;
  toggle: (area: ToggledArea) => void;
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
}: {
  place: WorkbenchPlace;
  /** The area toggles; left out where there are no areas (a phone, an older page). */
  areas?: AreaToggles;
  /** The layout menu, last; left out where nothing docks. */
  layoutMenu?: ReactNode;
}) {
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const setPaletteOpen = usePaletteStore((state) => state.setOpen);
  const keybindings = useSettings()?.keybindings;
  const paletteChip = shortcutLabel("palette.toggle", keybindings);

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b bg-chrome px-2 text-chrome-foreground">
      <Link
        to="/"
        className="rounded-md px-2 text-row font-semibold text-strong outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Loom
      </Link>
      <Breadcrumb place={place} />
      <div className="flex min-w-0 flex-1 items-center justify-center gap-1">
        <Button
          variant="ghost"
          size="icon-thumb"
          aria-label="Back"
          disabled={!canGoBack}
          onClick={() => router.history.back()}
        >
          <ArrowLeft />
        </Button>
        <Button
          variant="ghost"
          size="icon-thumb"
          aria-label="Forward"
          onClick={() => router.history.forward()}
        >
          <ArrowRight />
        </Button>
        <Button
          variant="search"
          size="sm"
          className="hidden w-full max-w-md md:inline-flex"
          onClick={() => setPaletteOpen(true)}
        >
          <Search />
          <span className="flex-1 text-left">Search or run a command</span>
          {paletteChip && <Kbd>{paletteChip}</Kbd>}
        </Button>
        <Button
          variant="ghost"
          size="icon-thumb"
          className="md:hidden"
          aria-label="Search or run a command"
          onClick={() => setPaletteOpen(true)}
        >
          <Search />
        </Button>
      </div>
      <NeedsYouButton />
      <Button
        variant="ghost"
        size="icon-thumb"
        aria-label="Doctor"
        onClick={() => openTab(router, "doctor")}
      >
        <Stethoscope />
      </Button>
      <Button
        variant="ghost"
        size="icon-thumb"
        aria-label="Settings"
        onClick={() => openTab(router, "settings")}
      >
        <Settings />
      </Button>
      {areas && (
        <div role="group" aria-label="Areas" className="flex items-center">
          {areaToggles.map(({ area, label, icon }) => (
            <Button
              key={area}
              variant="toggle"
              size="icon-thumb"
              aria-label={label}
              aria-pressed={areas.shown[area]}
              onClick={() => areas.toggle(area)}
            >
              {icon}
            </Button>
          ))}
        </div>
      )}
      {layoutMenu}
    </header>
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
  // What a screen reader hears when the count changes, not when it first loads.
  const [heard, setHeard] = useState(count);
  const [announcement, setAnnouncement] = useState("");
  if (count !== heard) {
    setHeard(count);
    if (heard !== undefined && count !== undefined) {
      setAnnouncement(count === 0 ? "Nothing needs you" : `${count} waiting for you`);
    }
  }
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
