// The wide workbench's rails, at its two edges below the top bar.
// - The left rail switches the left area between the workspace tree, Files,
//   Changes and Threads; pressing the one that shows hides the area.
// - The right rail opens the Needs-you inbox in the right area, with the count
//   of Sessions waiting under it, and Doctor and Settings as tabs.
// What shows is marked by a filled tile and a line on the rail's outer edge.

import { Button } from "@loom/ui/components/button";
import {
  Files,
  FolderTree,
  GitBranch,
  Inbox,
  MessagesSquare,
  Settings,
  Stethoscope,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { useNeedsYouCount } from "../chats/sessions-query.ts";
import type { LeftPanel } from "./dock.ts";

const leftButtons: { panel: LeftPanel; label: string; icon: ReactNode }[] = [
  { panel: "workspaces", label: "Workspaces", icon: <FolderTree /> },
  { panel: "files", label: "Files", icon: <Files /> },
  { panel: "changes", label: "Changes", icon: <GitBranch /> },
  { panel: "threads", label: "Threads", icon: <MessagesSquare /> },
];

export function LeftRail({
  shown,
  show,
}: {
  /** The left area's panel that shows, or null when the area is hidden. */
  shown: LeftPanel | null;
  /** Shows a panel, or hides the area when it is the one that shows. */
  show: (panel: LeftPanel) => void;
}) {
  return (
    <nav
      aria-label="Left rail"
      className="flex w-12 shrink-0 flex-col items-center gap-1 border-r bg-chrome py-2 text-chrome-foreground"
    >
      {leftButtons.map(({ panel, label, icon }) => (
        <RailButton
          key={panel}
          side="left"
          label={label}
          icon={icon}
          on={shown === panel}
          onClick={() => show(panel)}
        />
      ))}
    </nav>
  );
}

export function RightRail({
  inboxShown,
  toggleInbox,
  activeTab,
  openPage,
}: {
  inboxShown: boolean;
  toggleInbox: () => void;
  /** The tab the main area shows, as the URL names it. */
  activeTab: string | undefined;
  openPage: (page: "doctor" | "settings") => void;
}) {
  const count = useNeedsYouCount();
  const announcement = useNeedsYouAnnouncement(count);
  return (
    <nav
      aria-label="Right rail"
      className="flex w-12 shrink-0 flex-col items-center justify-between border-l bg-chrome py-2 text-chrome-foreground"
    >
      <div className="flex w-full flex-col items-center gap-1">
        <RailButton
          side="right"
          label="Needs you"
          name={count ? `Needs you (${count} waiting)` : "Needs you"}
          icon={<Inbox />}
          count={count}
          on={inboxShown}
          onClick={toggleInbox}
        />
        <span role="status" className="sr-only">
          {announcement}
        </span>
      </div>
      <div className="flex w-full flex-col items-center gap-1">
        <RailButton
          side="right"
          label="Doctor"
          icon={<Stethoscope />}
          on={activeTab === "doctor"}
          onClick={() => openPage("doctor")}
        />
        <RailButton
          side="right"
          label="Settings"
          icon={<Settings />}
          on={activeTab === "settings"}
          onClick={() => openPage("settings")}
        />
      </div>
    </nav>
  );
}

/**
 * A rail's button: what it shows sits on a tile, with a line on the rail's
 * outer edge; a count sits under the icon, where it never covers it.
 */
function RailButton({
  side,
  label,
  name = label,
  icon,
  on,
  count,
  onClick,
}: {
  side: "left" | "right";
  /** Its tooltip. */
  label: string;
  /** Its accessible name, which may carry a count. */
  name?: string;
  icon: ReactNode;
  on: boolean;
  count?: number;
  onClick: () => void;
}) {
  return (
    <div className="relative flex w-full flex-col items-center gap-0.5">
      {on && (
        <span
          aria-hidden
          className={
            side === "left"
              ? "absolute top-1 left-0 h-5 w-0.5 rounded-full bg-strong"
              : "absolute top-1 right-0 h-5 w-0.5 rounded-full bg-strong"
          }
        />
      )}
      <div className={on ? "rounded-lg bg-chosen" : undefined}>
        <Button
          variant="ghost"
          size="icon-thumb"
          aria-label={name}
          aria-pressed={on}
          title={label}
          onClick={onClick}
        >
          {icon}
        </Button>
      </div>
      {count !== undefined && count > 0 && (
        <span aria-hidden className="min-w-5 text-center text-2xs font-medium text-strong">
          {count}
        </span>
      )}
    </div>
  );
}

/** What a screen reader hears when the count of Sessions waiting changes, not when it first loads. */
export function useNeedsYouAnnouncement(count: number | undefined): string {
  const [heard, setHeard] = useState(count);
  const [announcement, setAnnouncement] = useState("");
  if (count !== heard) {
    setHeard(count);
    if (heard !== undefined && count !== undefined) {
      setAnnouncement(count === 0 ? "Nothing needs you" : `${count} waiting for you`);
    }
  }
  return announcement;
}
