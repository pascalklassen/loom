// Loom's frame: the sidebar, and one page at a time beside it under the top
// bar, and in the desktop app under a line of tabs, each of which holds a page
// (docs/adr/0004-one-page-at-a-time.md). The route renders the page. What
// opens over any page lives here too: the palette, the dialogs that make
// something new, move a Page, export or take a Project out of Loom, the quick note,
// and the toasts.

import { t } from "@loom/language";
import { Drawer, DrawerContent } from "@loom/ui/components/drawer";
import { Fold } from "@loom/ui/components/fold";
import { Toaster } from "@loom/ui/components/sonner";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useInboxCount } from "../backups/backups-query.ts";
import { WaitingMessages } from "../chats/waiting-messages.tsx";
import { SomethingMissing } from "../doctor/something-missing.tsx";
import { ExportDialog } from "../export/export-dialog.tsx";
import { useExport } from "../export/export-store.ts";
import { ImportDialog } from "../import/import-dialog.tsx";
import { useImport } from "../import/import-store.ts";
import { KeepingTrouble } from "../pages/keeping-trouble.tsx";
import { RemindersInLoom } from "../reminders/reminders-in-loom.tsx";
import { RepeatPanel } from "../repeats/repeat-panel.tsx";
import { MovePageDialog } from "../pages/move-page-dialog.tsx";
import { useMovePage } from "../pages/move-page-store.ts";
import { RemoveProjectDialog } from "../projects/remove-project-dialog.tsx";
import { useRemoveProject } from "../projects/remove-project-store.ts";
import { CommandPalette } from "../palette/command-palette.tsx";
import { usePaletteStore } from "../palette/palette-store.ts";
import { QuickNoteDialog } from "../quick-note/quick-note-dialog.tsx";
import { useQuickNote } from "../quick-note/quick-note-store.ts";
import { WaitingInLoom } from "../quick-note/waiting/waiting-in-loom.tsx";
import { NewWorkspaceReady } from "../workspaces/new-workspace-ready.tsx";
import { BesideContext } from "./beside.tsx";
import { CenterContext, underCenter } from "./center-place.tsx";
import { FootContext } from "./foot.tsx";
import { NewDialogs } from "./new-dialogs.tsx";
import { useNew } from "./new-store.ts";
import { useRememberThings } from "./recent-things.ts";
import { useSamePlace } from "./same-place.ts";
import { toggleSidebar, useSidebar } from "./sidebar-store.ts";
import { Sidebar } from "./sidebar.tsx";
import { TabLine } from "./tab-line.tsx";
import { TopBar, TopBarEndContext } from "./top-bar.tsx";
import { useWideScreen } from "./use-wide-screen.ts";
import { useHasTabs } from "./window-tabs.ts";
import { useWindowTitle } from "./window-title.ts";

export function Shell({ children }: { children: ReactNode }) {
  const wide = useWideScreen();
  const hidden = useSidebar((state) => state.hidden);
  const drawer = useSidebar((state) => state.drawer);
  const [end, setEnd] = useState<HTMLElement | null>(null);
  const [corner, setCorner] = useState<HTMLElement | null>(null);
  const [beside, setBeside] = useState<HTMLElement | null>(null);
  const [center, setCenter] = useState<HTMLElement | null>(null);
  const [foot, setFoot] = useState<HTMLElement | null>(null);
  const ends = useMemo(() => ({ end, corner }), [end, corner]);
  const main = useRef<HTMLElement>(null);
  useRememberThings();
  useWindowTitle();
  useDrawerMakesWay();
  const docked = wide && !hidden;
  const hasTabs = useHasTabs();
  useSamePlace(main);

  return (
    <div className="flex h-svh overflow-hidden bg-background text-foreground print:block print:h-auto print:overflow-visible">
      {/* At its end, so that it slides out of the window instead of being covered. */}
      <Fold open={docked} along="width" className="flex shrink-0 justify-end print:hidden">
        <div {...underCenter} className="w-66 shrink-0">
          <Sidebar />
        </div>
      </Fold>
      {!wide && (
        <Drawer open={drawer} onOpenChange={useSidebar.getState().setDrawer}>
          <DrawerContent label={t("shell.sidebar")}>
            <Sidebar />
          </DrawerContent>
        </Drawer>
      )}
      <div className="flex min-w-0 flex-1 flex-col print:block">
        {hasTabs && <TabLine sidebarShown={docked} toggleSidebar={toggleSidebar} />}
        <div
          data-page-and-beside
          data-below-tabs={hasTabs ? "" : undefined}
          {...underCenter}
          className="flex min-h-0 min-w-0 flex-1"
        >
          <div data-frame className="@container/frame flex min-w-0 flex-1 flex-col">
            <TopBar
              sidebarShown={docked}
              toggleSidebar={toggleSidebar}
              setEnd={setEnd}
              setCorner={setCorner}
            />
            <SomethingMissing />
            <KeepingTrouble main={main} />
            <TopBarEndContext value={ends}>
              <FootContext value={foot}>
                <BesideContext value={beside}>
                  <CenterContext value={center}>
                    {/* What is as high as the frame scrolls in itself, and has no use for the room. */}
                    <main
                      ref={main}
                      className="min-h-0 flex-1 scroll-room-0 overflow-auto has-[>.h-full]:[scrollbar-gutter:auto] print:overflow-visible"
                    >
                      {children}
                    </main>
                  </CenterContext>
                </BesideContext>
              </FootContext>
            </TopBarEndContext>
            {/* Last too, as what KeepingTrouble says may be: that stands over it. */}
            <div ref={setFoot} className="order-last flex shrink-0 flex-col empty:hidden" />
          </div>
          <div ref={setBeside} data-beside="" className="contents print:hidden" />
        </div>
      </div>
      <div ref={setCenter} className="contents print:hidden" />
      <WaitingAnnouncement />
      <CommandPalette />
      <NewDialogs />
      <MovePageDialog />
      <RepeatPanel />
      <RemoveProjectDialog />
      <ExportDialog />
      <ImportDialog />
      <QuickNoteDialog />
      <WaitingInLoom />
      <RemindersInLoom />
      <Toaster />
      <NewWorkspaceReady />
      <WaitingMessages />
    </div>
  );
}

/**
 * The drawer shuts once what was pressed in it shows: a page, also the one that
 * shows already, the palette, a dialog.
 */
function useDrawerMakesWay(): void {
  const router = useRouter();
  const searching = usePaletteStore((state) => state.open);
  const making = useNew(
    (state) => state.addingProject || state.workspaceIn !== null || state.repositoryFor !== null,
  );
  const moving = useMovePage((state) => state.open);
  const removing = useRemoveProject((state) => state.open);
  const exporting = useExport((state) => state.open);
  const importing = useImport((state) => state.open);
  const noting = useQuickNote((state) => state.open);
  const covered = searching || making || moving || removing || exporting || importing || noting;
  useEffect(
    () => router.subscribe("onBeforeNavigate", () => useSidebar.getState().setDrawer(false)),
    [router],
  );
  useEffect(() => {
    if (covered) useSidebar.getState().setDrawer(false);
  }, [covered]);
}

/** Says a change of how much waits in the Inbox to a screen reader, not the count it starts with. */
function WaitingAnnouncement() {
  const count = useInboxCount();
  const [heard, setHeard] = useState(count);
  const [announcement, setAnnouncement] = useState("");
  if (count !== heard) {
    setHeard(count);
    if (heard !== undefined && count !== undefined) {
      setAnnouncement(
        count === 0 ? t("shell.nothingNeedsYou") : t("shell.waitingForYou", { count }),
      );
    }
  }
  return (
    <span role="status" className="sr-only">
      {announcement}
    </span>
  );
}
