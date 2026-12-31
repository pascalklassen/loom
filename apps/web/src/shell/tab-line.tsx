// The line of tabs over the page, in a window of the desktop app (window-tabs.ts): before them
// the window's menu, the sidebar's toggle, Back and Forward, which are about the tab that shows,
// and after them "+". On Windows it is the window's title bar. A press shows a tab; the
// middle button, Delete and its "✕" close it; dragging it, or Alt with an arrow, puts it in order.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Gliding } from "@loom/ui/components/gliding";
import { cn } from "@loom/ui/lib/class-names";
import { Plus, X } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent } from "react";
import { DropLine, stepped, useDragOrder, useFocusAfter } from "../databases/use-drag-order.tsx";
import { host } from "../host.ts";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { shortcutLabel } from "../keyboard/shortcut-label.ts";
import { useSettings } from "../settings/settings-query.ts";
import { copyText } from "./copy-text.ts";
import { placeIcon } from "./place-icon.tsx";
import { thingOf, titleAlone } from "./things.tsx";
import { useTitleBarLook } from "./title-bar.ts";
import { WindowButtons } from "./top-bar.tsx";
import { usePlaces } from "./trail.ts";
import { TreeContextMenu, type TreeMenuItem } from "./tree-menu.tsx";
import {
  addressOf,
  closeTabs,
  openNewTab,
  placeTab,
  reopenTab,
  showTab,
  useWindowTabs,
  type WindowTab,
} from "./window-tabs.ts";

const platform = detectPlatform();

export function TabLine(props: { sidebarShown: boolean; toggleSidebar: () => void }) {
  const placeOf = usePlaces();
  const { tabs, shown, closed } = useWindowTabs();
  const overrides = useSettings()?.keybindings;
  const ids = tabs.map(({ id }) => id);
  const line = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useTitleBarLook(line);
  const tabThatShows = () => list.current?.querySelector<HTMLElement>("[aria-selected=true]");
  const focusAfter = useFocusAfter([...ids, shown]);
  // The keys are about the tab that shows, so within the line the focus goes along with it,
  // whatever showed another one: a key, a press, or the tab that had it was closed.
  useEffect(() =>
    useWindowTabs.subscribe((now, before) => {
      if (orderOf(now) === orderOf(before)) return;
      if (list.current?.contains(document.activeElement)) focusAfter(tabThatShows);
    }),
  );
  const order = useDragOrder({ ids, across: true, place: placeTab });

  const step = (id: string, by: 1 | -1) => {
    const before = stepped(ids, id, by);
    if (before === undefined) return;
    order.glides();
    placeTab(id, before);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Delete") return closeTabs([shown]);
    const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!by) return;
    event.preventDefault();
    const next = ids[ids.indexOf(shown) + by];
    if (next === undefined) return;
    if (event.altKey) step(shown, by);
    else showTab(next);
  };
  const itemsFor = (tab: WindowTab): TreeMenuItem[] => {
    const at = ids.indexOf(tab.id);
    const address = new URL(addressOf(tab), window.location.origin).href;
    const alone = tabs.length === 1 ? t("shell.tabs.onlyOne") : null;
    return [
      { label: t("shell.copyLink"), run: () => copyText(address, "link") },
      ...(host.windows
        ? [
            {
              label: t("shell.tabs.toNewWindow"),
              withheld: alone,
              run: () => {
                host.windows!.open(address);
                closeTabs([tab.id]);
              },
            },
          ]
        : []),
      {
        label: t("shell.tabs.left"),
        separated: true,
        keys: formatChord("Alt+ArrowLeft", platform),
        withheld: alone ?? (at === 0 ? t("shell.tabs.first") : null),
        run: () => step(tab.id, -1),
      },
      {
        label: t("shell.tabs.right"),
        keys: formatChord("Alt+ArrowRight", platform),
        withheld: alone ?? (at === ids.length - 1 ? t("shell.tabs.last") : null),
        run: () => step(tab.id, 1),
      },
      {
        label: t("shell.tabs.close"),
        separated: true,
        keys: shortcutLabel("windowTab.close", overrides),
        withheld: alone,
        run: () => closeTabs([tab.id]),
      },
      {
        label: t("shell.tabs.closeOthers"),
        withheld: alone,
        run: () => closeTabs(ids.filter((id) => id !== tab.id)),
      },
      {
        label: t("shell.tabs.closeRight"),
        withheld: alone ?? (at === ids.length - 1 ? t("shell.tabs.last") : null),
        run: () => closeTabs(ids.slice(at + 1)),
      },
      {
        label: t("shell.tabs.reopen"),
        separated: true,
        keys: shortcutLabel("windowTab.reopen", overrides),
        withheld: closed.length === 0 ? t("shell.tabs.noneClosed") : null,
        run: reopenTab,
      },
    ];
  };

  return (
    <div
      ref={line}
      data-title-bar
      data-under-center
      className="flex min-h-10 shrink-0 items-stretch border-b bg-sidebar text-sidebar-foreground print:hidden"
    >
      <div className="flex shrink-0 items-center gap-1 px-2">
        <WindowButtons {...props} />
      </div>
      <Gliding when={ids} of={tabsIn(list)} room={() => list.current}>
        <div
          ref={list}
          role="tablist"
          aria-label={t("shell.tabs.all")}
          onKeyDown={onKeyDown}
          className="flex min-w-0 border-l"
        >
          {tabs.map((tab) => {
            const { key, title: name, known } = placeOf(addressOf(tab));
            const thing = thingOf(key, known);
            const title = thing ? titleAlone(thing) : name;
            const isShown = tab.id === shown;
            return (
              <TreeContextMenu
                key={tab.id}
                items={itemsFor(tab)}
                label={t("workbench.menuOf", { name: title })}
              >
                <span
                  role="presentation"
                  data-window-tab=""
                  className={cn(
                    "group/tab relative flex w-50 min-w-0 shrink",
                    isShown && "min-w-32",
                    order.isDragged(tab.id) && "opacity-50",
                  )}
                  {...order.target(tab.id)}
                >
                  <DropLine across edge={order.lineAt(tab.id)} />
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isShown}
                    tabIndex={isShown ? 0 : -1}
                    title={title}
                    className={cn(
                      "@container/tab flex min-w-0 flex-1 items-center overflow-clip border-r text-xs text-muted-foreground outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-ring",
                      "in-data-[slot=lifted]:rounded-md in-data-[slot=lifted]:border-0 in-data-[slot=lifted]:bg-background in-data-[slot=lifted]:shadow-float",
                      isShown
                        ? // Over the line under it, so that it goes on into its page.
                          "-mb-px bg-background font-medium text-strong"
                        : "hover:bg-accent hover:text-accent-foreground",
                    )}
                    {...order.source(tab.id)}
                    onClick={() => showTab(tab.id)}
                    // A middle press would start the browser's own scrolling.
                    onMouseDown={(event) => event.button === 1 && event.preventDefault()}
                    onAuxClick={(event) => event.button === 1 && closeTabs([tab.id])}
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2 pl-3 @max-[4rem]/tab:justify-center @max-[4rem]/tab:pl-0 [&>svg]:size-4 [&>svg]:shrink-0">
                      {placeIcon(key, known)}
                      <span className="min-w-0 flex-1 truncate text-left @max-[4rem]/tab:sr-only">
                        {title}
                      </span>
                      {tabs.length > 1 && <CloseMark tab={tab} isShown={isShown} />}
                    </span>
                  </button>
                </span>
              </TreeContextMenu>
            );
          })}
        </div>
      </Gliding>
      <div className="flex shrink-0 items-center px-1.5">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("shell.tabs.new")}
          title={[t("shell.tabs.new"), shortcutLabel("windowTab.new", overrides)]
            .filter(Boolean)
            .join(" · ")}
          onClick={() => openNewTab()}
        >
          <Plus />
        </Button>
      </div>
    </div>
  );
}

/** Which tabs there are, in their order, and which one shows. */
const orderOf = ({ tabs, shown }: ReturnType<typeof useWindowTabs.getState>) =>
  [...tabs.map(({ id }) => id), shown].join(" ");

const tabsIn = (list: { current: HTMLElement | null }) => () =>
  list.current?.querySelectorAll<HTMLElement>("[data-window-tab]");

/**
 * Not a button of its own: a control inside a tab breaks the tab pattern, and Delete closes
 * the tab. It shows on the one that shows, and on another under the pointer.
 */
function CloseMark({ tab, isShown }: { tab: WindowTab; isShown: boolean }) {
  return (
    <span
      aria-hidden
      data-close=""
      title={t("common.close")}
      className={cn(
        "mr-1.5 flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground",
        !isShown && "hidden group-hover/tab:flex touch:flex @max-[4rem]/tab:hidden!",
      )}
      // The tab isn't taken hold of by it.
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        closeTabs([tab.id]);
      }}
    >
      <X className="size-3.5" />
    </span>
  );
}
