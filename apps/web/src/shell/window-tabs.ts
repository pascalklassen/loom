// The tabs of a window of the desktop app (docs/adr/0004-one-page-at-a-time.md). Each is a
// place in Loom with the steps that led to it, so Back and Forward stay within it, and one
// shows at a time. The router reads where the person is from `tabsHistory`, and a change of
// tab is one more step to it. In a browser there are none: that has tabs of its own.

import { createHistory, type RouterHistory } from "@tanstack/react-router";
import { create } from "zustand";
import { inFrontOf } from "../databases/use-drag-order.tsx";
import { homeLink } from "./links.ts";

/** A step of a tab: an address, and what the router keeps with it. */
interface Place {
  href: string;
  state: RouterHistory["location"]["state"];
}

export interface WindowTab {
  id: string;
  places: readonly Place[];
  /** Which of them it is at. */
  at: number;
  /** The tab it was opened from: those from one stand side by side after it. */
  from?: string;
}

interface WindowTabs {
  /** In their order; none in a browser. */
  tabs: readonly WindowTab[];
  /** The id of the one that shows. */
  shown: string;
  /** Those that were closed, the last one last, each with where it stood. */
  closed: readonly { tab: WindowTab; index: number }[];
}

const none: WindowTabs = { tabs: [], shown: "", closed: [] };
export const useWindowTabs = create<WindowTabs>()(() => none);

/** Whether this window has tabs. */
export const useHasTabs = () => useWindowTabs(({ tabs }) => tabs.length > 0);

export const addressOf = ({ places, at }: WindowTab): string => places[at]!.href;

const shownIn = ({ tabs, shown }: WindowTabs): WindowTab => tabs.find(({ id }) => id === shown)!;

/** Whether the tab that shows has a step to go forward to. */
export function hasAhead(state: WindowTabs): boolean {
  const { places, at } = shownIn(state);
  return at < places.length - 1;
}

const mostClosed = 20;
/** Kept for a reload, and gone with the window. */
const keptAs = "loom.window-tabs";

const newKey = () => Math.random().toString(36).slice(2, 10);

/** As the router makes them for the steps it adds. */
function placeAt(index: number, href: string): Place {
  const key = newKey();
  return { href, state: { key, __TSR_key: key, __TSR_index: index } };
}

const newTab = (href: string): WindowTab => ({ id: newKey(), places: [placeAt(0, href)], at: 0 });

/** What the router goes by in a window that has tabs. */
let history: RouterHistory | null = null;

/**
 * Gives this window tabs, with the ones it had before a reload, and answers with the history
 * for the router. The window's own address follows the tab that shows.
 */
export function tabsHistory(): RouterHistory {
  const { pathname, search, hash } = window.location;
  useWindowTabs.setState(keptTabs(pathname + search + hash), true);
  keep();
  history = createHistory({
    getLocation: () => {
      const { places, at } = shownIn(useWindowTabs.getState());
      const { href, state } = places[at]!;
      // As a browser reads it, so that an address never leads out of Loom.
      const url = new URL(href, window.location.origin);
      return {
        href: url.pathname + url.search + url.hash,
        pathname: url.pathname,
        search: url.search,
        hash: url.hash,
        state,
      };
    },
    getLength: () => shownIn(useWindowTabs.getState()).places.length,
    pushState: (href: string, state: Place["state"]) =>
      changeShown(({ places, at, ...tab }) => ({
        ...tab,
        places: [...places.slice(0, at + 1), { href, state }],
        at: at + 1,
      })),
    replaceState: (href: string, state: Place["state"]) =>
      changeShown((tab) => ({ ...tab, places: tab.places.with(tab.at, { href, state }) })),
    go,
    back: () => go(-1),
    forward: () => go(1),
    createHref: (href) => href,
  });
  return history;
}

/** The tabs from before a reload. One that led elsewhere, such as Home after a crash, is a step there. */
function keptTabs(here: string): WindowTabs {
  const kept = read();
  if (!kept) {
    const tab = newTab(here);
    return { ...none, tabs: [tab], shown: tab.id };
  }
  const tab = shownIn(kept);
  if (addressOf(tab) === here) return kept;
  const at = tab.at + 1;
  return withTab(kept, { ...tab, places: [...tab.places.slice(0, at), placeAt(at, here)], at });
}

function read(): WindowTabs | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(keptAs) ?? "null") as WindowTabs | null;
    return kept && shownIn(kept) ? { ...none, ...kept } : null;
  } catch {
    return null;
  }
}

function keep(): void {
  const { tabs, shown } = useWindowTabs.getState();
  window.history.replaceState(null, "", addressOf(shownIn({ tabs, shown, closed: [] })));
  try {
    sessionStorage.setItem(keptAs, JSON.stringify({ tabs, shown }));
  } catch {
    // Without room for them a reload has only the one that shows.
  }
}

const withTab = (state: WindowTabs, tab: WindowTab): WindowTabs => ({
  ...state,
  tabs: state.tabs.map((each) => (each.id === tab.id ? tab : each)),
});

function changeShown(changed: (tab: WindowTab) => WindowTab): void {
  const state = useWindowTabs.getState();
  useWindowTabs.setState(withTab(state, changed(shownIn(state))));
  keep();
}

const go = (by: number): void =>
  changeShown((tab) => ({ ...tab, at: Math.min(Math.max(tab.at + by, 0), tab.places.length - 1) }));

/** Puts the tabs so, and has the router go to the one that shows if that is another. */
function change(next: Partial<WindowTabs>): void {
  const before = useWindowTabs.getState().shown;
  useWindowTabs.setState(next);
  keep();
  if (useWindowTabs.getState().shown !== before) history?.notify({ type: "GO", index: 0 });
}

/** Opens a place in a tab of its own, after the one that shows; `behind` leaves that one showing. */
export function openTab(href: string, { behind = false }: { behind?: boolean } = {}): void {
  const { tabs, shown } = useWindowTabs.getState();
  const tab = { ...newTab(href), from: shown };
  let index = tabs.findIndex(({ id }) => id === shown) + 1;
  while (tabs[index]?.from === shown) index += 1;
  change({ tabs: tabs.toSpliced(index, 0, tab), ...(!behind && { shown: tab.id }) });
}

/** Another tab, after all of them, at Home: where Loom opens. */
export function openNewTab(): void {
  const { tabs } = useWindowTabs.getState();
  const tab = newTab(homeLink.to);
  change({ tabs: [...tabs, tab], shown: tab.id });
}

export const showTab = (id: string): void => change({ shown: id });

/** Shows the one before or after the one that shows, and goes on at the other end. */
export function showTabBy(by: 1 | -1): void {
  const { tabs, shown } = useWindowTabs.getState();
  const at = tabs.findIndex(({ id }) => id === shown) + by;
  showTab(tabs.at(at % tabs.length)!.id);
}

/** Closes these, but never the last one, which goes with its window. */
export function closeTabs(ids: readonly string[]): void {
  const { tabs, shown, closed } = useWindowTabs.getState();
  const left = tabs.filter(({ id }) => !ids.includes(id));
  if (left.length === 0 || left.length === tabs.length) return;
  const at = tabs.findIndex(({ id }) => id === shown);
  const next =
    tabs.slice(at).find((tab) => left.includes(tab)) ??
    tabs.slice(0, at).findLast((tab) => left.includes(tab))!;
  // The first of them is the first to come back.
  const gone = tabs.flatMap((tab, index) => (left.includes(tab) ? [] : [{ tab, index }]));
  change({
    tabs: left,
    shown: next.id,
    closed: [...closed, ...gone.toReversed()].slice(-mostClosed),
  });
}

/** Opens the one again that was closed last, where it stood and with its steps. */
export function reopenTab(): void {
  const { tabs, closed } = useWindowTabs.getState();
  const last = closed.at(-1);
  if (!last) return;
  change({
    tabs: tabs.toSpliced(last.index, 0, last.tab),
    shown: last.tab.id,
    closed: closed.slice(0, -1),
  });
}

/** Puts one in front of another, or with null last. */
export function placeTab(id: string, before: string | null): void {
  const { tabs } = useWindowTabs.getState();
  const order = inFrontOf(
    tabs.map((tab) => tab.id),
    id,
    before,
  );
  change({ tabs: order.map((each) => tabs.find((tab) => tab.id === each)!) });
}

/** Without tabs again, as in a browser: for tests and stories. */
export function withoutTabs(): void {
  history = null;
  useWindowTabs.setState(none, true);
  sessionStorage.removeItem(keptAs);
}

/**
 * The mouse's own Back and Forward buttons, which a browser sees to by its history. In a window
 * with tabs that has a single step.
 */
export function followMouseButtons(router: RouterHistory): void {
  if (router !== history) return;
  window.addEventListener("mouseup", (event) => {
    if (event.button !== 3 && event.button !== 4) return;
    event.preventDefault();
    if (event.button === 3) router.back();
    else router.forward();
  });
}
