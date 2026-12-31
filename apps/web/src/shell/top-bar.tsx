// The top bar over the page: the sidebar's toggle, Back and Forward, the way
// down to where the person is, and at its end what the page itself puts there
// (`TopBarEnd`), with the star that makes the page a favourite. It also says
// when the connection to the server is lost. The sidebar's toggle, Back and Forward stand in
// the line of tabs over it where the window has one (tab-line.tsx). That is the title bar then,
// in the desktop window on Windows, and else this is: it moves the window, opens its menu, and
// the window's own buttons sit over its right end (data-title-bar in globals.css, and
// title-bar.ts).

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { Link, useCanGoBack, useRouter, useSearch } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, CloudOff, Menu, PanelLeft, Star } from "lucide-react";
import { createContext, Fragment, use, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useInboxCount } from "../backups/backups-query.ts";
import { host } from "../host.ts";
import { PickedIcon } from "../pages/page-icon.tsx";
import { useUnsent } from "../pages/unsent-store.ts";
import { useConnection } from "../rpc/connection.ts";
import type { CodeSearch } from "../search.ts";
import { useAfter } from "../use-after.ts";
import { panelTitle, tabParams } from "../workbench/panel-kinds.ts";
import { useFavourite } from "./favourites.ts";
import { useCanGoForward } from "./forward.ts";
import { staysAsWide } from "./held-page.ts";
import { useThings } from "./things.tsx";
import { useSteps, useTrail, type Step } from "./trail.ts";
import { useTitleBarLook } from "./title-bar.ts";
import { useHasTabs } from "./window-tabs.ts";

/** Where `TopBarEnd` draws, once it is on the page: before the star, and in the corner after it. */
interface Ends {
  end: HTMLElement | null;
  corner: HTMLElement | null;
}
export const TopBarEndContext = createContext<Ends>({ end: null, corner: null });

/**
 * What a page puts at the end of the top bar: buttons about the page itself.
 * `corner` puts them after the star: a "…", or the toggle of what is under it.
 */
export function TopBarEnd({ corner, children }: { corner?: boolean; children: ReactNode }) {
  const ends = use(TopBarEndContext);
  const at = corner ? ends.corner : ends.end;
  return at && createPortal(children, at);
}

export function TopBar({
  sidebarShown,
  toggleSidebar,
  setEnd,
  setCorner,
}: {
  sidebarShown: boolean;
  toggleSidebar: () => void;
  /** Hands the shell the bar's end, for `TopBarEndContext`. */
  setEnd: (end: HTMLElement | null) => void;
  /** The same for what is after the star. */
  setCorner: (corner: HTMLElement | null) => void;
}) {
  const bar = useRef<HTMLElement>(null);
  const hasTabs = useHasTabs();
  useTitleBarLook(bar, !hasTabs);
  return (
    <header
      ref={bar}
      data-title-bar={hasTabs ? undefined : ""}
      {...staysAsWide}
      className="@container/bar relative flex min-h-11.5 max-w-[calc(100%-var(--held))] shrink-0 items-center gap-1 bg-background px-2 text-foreground print:hidden"
    >
      {!hasTabs && <WindowButtons {...{ sidebarShown, toggleSidebar }} />}
      <Breadcrumb />
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <LostConnection />
        <div ref={setEnd} className="flex shrink-0 items-center gap-1 empty:hidden" />
        <FavouriteStar />
        <div ref={setCorner} className="flex shrink-0 items-center gap-1 empty:hidden" />
      </div>
    </header>
  );
}

/** What is about the window and not about the page: its menu, the sidebar, Back and Forward. */
export function WindowButtons({
  sidebarShown,
  toggleSidebar,
}: {
  sidebarShown: boolean;
  toggleSidebar: () => void;
}) {
  return (
    <>
      {host.titleBar && <AppMenuButton showAppMenu={host.titleBar.showAppMenu} />}
      <SidebarToggle shown={sidebarShown} toggle={toggleSidebar} />
      <BackForward />
    </>
  );
}

/** A shorter gap mends itself before the person could act on it. */
const lostAfterMs = 3000;

/**
 * What the bar says of the connection: that it is lost, or that something typed isn't
 * sent, once either has been so for three seconds.
 */
export function useConnectionNotice(): "lost" | "unsent" | null {
  const open = useConnection((state) => state.open);
  const unsent = useUnsent(({ waiting }) => waiting.size > 0);
  const lost = useAfter(!open, lostAfterMs);
  // Also when the connection holds, as far as is known, and Loom doesn't answer.
  const waits = useAfter(unsent, lostAfterMs) || (lost && unsent);
  return waits ? "unsent" : lost ? "lost" : null;
}

/**
 * Says that the connection is lost, once it has been for three seconds, until
 * it is back; and when something typed waits for it here, until that is sent. It sits
 * in the bar where that has the room, else it hangs below it, so nothing moves. What
 * opens over a page there starts below it (`below-notice`).
 */
function LostConnection() {
  const notice = useConnectionNotice();
  const trouble = useUnsent((state) => state.trouble);
  return (
    <div
      role="status"
      className="pointer-events-none absolute top-full right-3 z-10 @2xl/bar:static"
    >
      {notice && (
        <span
          data-notice={trouble ? undefined : ""}
          className={cn(
            "flex items-center gap-1.5 rounded-full bg-popover px-3 py-1 text-xs whitespace-nowrap text-popover-foreground shadow-float @2xl/bar:bg-transparent @2xl/bar:shadow-none",
            // The note of the trouble says it there already (keeping-trouble.tsx).
            trouble && "@max-2xl/bar:hidden",
          )}
        >
          <CloudOff aria-hidden className="size-3.5 shrink-0" />
          {notice === "unsent"
            ? t(trouble?.why === "full" ? "shell.notSent" : "shell.notSentKept")
            : t("shell.connectionLost")}
        </span>
      )}
    </div>
  );
}

/**
 * Makes what shows a favourite, or no longer one; not on a page of Loom's own,
 * nor where nothing is, or only something in the Trash.
 */
function FavouriteStar() {
  const place = useTrail().at(-1) ?? "";
  const thing = useThings()(place);
  const favourite = useFavourite(place);
  if (!thing || !favourite) return null;
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={t("shell.favorite")}
      title={favourite.is ? t("shell.removeFavorite") : t("shell.addFavorite")}
      aria-pressed={favourite.is}
      onClick={favourite.toggle}
    >
      <Star className={cn("transition-[fill]", favourite.is && "fill-current")} />
    </Button>
  );
}

/** While the sidebar is away, a dot says that the Inbox, which is in it, holds something. */
function SidebarToggle({ shown, toggle }: { shown: boolean; toggle: () => void }) {
  const waiting = useInboxCount() ?? 0;
  const tells = !shown && waiting > 0;
  return (
    <span className="relative flex">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={
          shown
            ? t("shell.hideSidebar")
            : tells
              ? t("shell.showSidebarWaiting", { count: waiting })
              : t("shell.showSidebar")
        }
        onClick={toggle}
      >
        <PanelLeft />
      </Button>
      {tells && (
        <span
          aria-hidden
          className="pointer-events-none absolute top-1 right-1 size-2 rounded-full bg-needs-you-foreground touch:top-2.5 touch:right-2.5"
        />
      )}
    </span>
  );
}

function BackForward() {
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const canGoForward = useCanGoForward();
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t("shell.back")}
        disabled={!canGoBack}
        onClick={() => router.history.back()}
      >
        <ArrowLeft />
      </Button>
      {/* A phone has no room for it, and its own gestures. */}
      <span className="flex max-md:hidden">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("shell.forward")}
          disabled={!canGoForward}
          onClick={() => router.history.forward()}
        >
          <ArrowRight />
        </Button>
      </span>
    </>
  );
}

/**
 * The way down to the page, each step a link; a phone names the last one only,
 * and in Code the open file in its place.
 */
function Breadcrumb() {
  const steps = useSteps();
  const { tab, panel }: CodeSearch = useSearch({ strict: false });
  const open = tab && !panel ? tabParams(tab) : undefined;
  const phoneTitle = open && panelTitle(open);
  if (steps.length === 0) return null;
  // In a short bar the Project makes room for the Workspace and what is in it.
  const leavesEarly = (index: number) => index === 0 && steps.length > 2;
  return (
    <nav aria-label={t("shell.breadcrumb")} className="min-w-0 pl-1">
      <ol className="flex min-w-0 items-center gap-1.5 text-row">
        {steps.map(({ key, title, icon, link }, index) => {
          const last = index === steps.length - 1;
          return (
            <Fragment key={key}>
              {index > 0 && (
                <li
                  aria-hidden
                  className={cn(
                    "text-muted-foreground max-md:hidden",
                    leavesEarly(index - 1) && "@max-xl/bar:hidden",
                  )}
                >
                  /
                </li>
              )}
              <li
                className={cn(
                  "truncate",
                  last ? "min-w-10" : "min-w-0 max-md:hidden",
                  leavesEarly(index) && "@max-xl/bar:hidden",
                )}
              >
                {last ? (
                  <span aria-current="page" title={title} className="text-strong">
                    {phoneTitle ? (
                      <>
                        <span className="max-md:hidden">{title}</span>
                        <span className="md:hidden">{phoneTitle}</span>
                      </>
                    ) : (
                      <StepName title={title} icon={icon} />
                    )}
                  </span>
                ) : (
                  <Link
                    {...link}
                    // The way back up, not the page itself.
                    activeOptions={{ exact: true }}
                    title={title}
                    className="rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <StepName title={title} icon={icon} />
                  </Link>
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}

/** A step's name, a Page's after its icon. */
function StepName({ title, icon }: Pick<Step, "title" | "icon">) {
  return icon ? (
    <>
      <span aria-hidden>
        <PickedIcon icon={icon} className="inline size-4 align-text-bottom" />
      </span>{" "}
      {title}
    </>
  ) : (
    title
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
      aria-label={t("shell.appMenu")}
      onClick={(event) => {
        const { left, bottom } = event.currentTarget.getBoundingClientRect();
        void showAppMenu({ x: left, y: bottom });
      }}
    >
      <Menu />
    </Button>
  );
}
