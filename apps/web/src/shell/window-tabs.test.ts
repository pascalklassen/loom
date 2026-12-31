// @vitest-environment happy-dom
import { createMemoryHistory, type RouterHistory } from "@tanstack/react-router";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  addressOf,
  closeTabs,
  followMouseButtons,
  hasAhead,
  openNewTab,
  openTab,
  placeTab,
  reopenTab,
  showTab,
  showTabBy,
  tabsHistory,
  useWindowTabs,
  withoutTabs,
} from "./window-tabs.ts";

let history: RouterHistory;
beforeEach(() => {
  window.history.replaceState(null, "", "/");
  history = tabsHistory();
});
afterEach(withoutTabs);

/** The addresses in their order, the one that shows in brackets. */
const line = () => {
  const { tabs, shown } = useWindowTabs.getState();
  return tabs.map((tab) => (tab.id === shown ? `[${addressOf(tab)}]` : addressOf(tab))).join(" ");
};
const idOf = (address: string) =>
  useWindowTabs.getState().tabs.find((tab) => addressOf(tab) === address)!.id;
const behind = { behind: true };
/** Whether something in Loom took the button. */
function press(button: number): boolean {
  const event = new MouseEvent("mouseup", { button, cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

test("a window starts with one tab, at its address", () => {
  expect(line()).toBe("[/]");
  expect(history.location.pathname).toBe("/");
  expect(history.canGoBack()).toBe(false);
});

test("a tab opened behind leaves the one that shows, and those from one tab stand in their order", () => {
  const heard: string[] = [];
  history.subscribe(({ location }) => heard.push(location.pathname));
  openTab("/pages/a", behind);
  openTab("/pages/b", behind);
  expect(line()).toBe("[/] /pages/a /pages/b");
  expect(heard).toEqual([]);
  openTab("/pages/c?view=x#part");
  expect(line()).toBe("/ /pages/a /pages/b [/pages/c?view=x#part]");
  expect(heard).toEqual(["/pages/c"]);
  expect(history.location).toMatchObject({ search: "?view=x", hash: "#part" });
  expect(window.location.href).toContain("/pages/c?view=x#part");
});

test("a new tab opens Home, after all the others", () => {
  openTab("/a", behind);
  openNewTab();
  expect(line()).toBe("/ /a [/]");
});

test("Back and Forward stay within a tab", () => {
  history.push("/pages/a");
  history.push("/pages/b");
  openTab("/pages/c");
  expect(history.canGoBack()).toBe(false);
  history.back();
  expect(line()).toBe("/pages/b [/pages/c]");
  showTabBy(-1);
  expect(history.canGoBack()).toBe(true);
  history.back();
  expect(line()).toBe("[/pages/a] /pages/c");
  expect(hasAhead(useWindowTabs.getState())).toBe(true);
  history.forward();
  expect(line()).toBe("[/pages/b] /pages/c");
  history.go(-2);
  expect(line()).toBe("[/] /pages/c");
  // Going somewhere else drops what was ahead.
  history.push("/inbox");
  expect(hasAhead(useWindowTabs.getState())).toBe(false);
  history.replace("/trash");
  history.back();
  expect(line()).toBe("[/] /pages/c");
});

test("closing the tab that shows goes on to the next one, else the one before", () => {
  openTab("/a", behind);
  openTab("/b", behind);
  showTab(idOf("/a"));
  closeTabs([idOf("/a")]);
  expect(line()).toBe("/ [/b]");
  closeTabs([idOf("/b")]);
  expect(line()).toBe("[/]");
  // The last one goes with its window.
  closeTabs([idOf("/")]);
  expect(line()).toBe("[/]");
});

test("closed tabs come back where they stood, with their steps", () => {
  openTab("/a");
  history.push("/a2");
  showTabBy(1);
  openTab("/b", behind);
  expect(line()).toBe("[/] /a2 /b");
  closeTabs([idOf("/b"), idOf("/a2")]);
  expect(line()).toBe("[/]");
  reopenTab();
  reopenTab();
  reopenTab();
  expect(line()).toBe("/ /a2 [/b]");
  showTab(idOf("/a2"));
  history.back();
  expect(history.location.pathname).toBe("/a");
});

test("a tab goes in front of another, or last", () => {
  openTab("/a", behind);
  openTab("/b", behind);
  placeTab(idOf("/b"), idOf("/"));
  expect(line()).toBe("/b [/] /a");
  placeTab(idOf("/b"), null);
  expect(line()).toBe("[/] /a /b");
});

test("a reload has the same tabs, and one that led elsewhere is a step", () => {
  history.push("/a");
  openTab("/b", behind);
  history = tabsHistory();
  expect(line()).toBe("[/a] /b");
  history.back();
  expect(history.location.pathname).toBe("/");
  window.history.replaceState(null, "", "/inbox");
  history = tabsHistory();
  expect(line()).toBe("[/inbox] /b");
  expect(history.canGoBack()).toBe(true);
  history.back();
  expect(history.location.pathname).toBe("/");
});

test("the mouse's own buttons go back and forward in the tab that shows", () => {
  // A browser's own history sees to them.
  followMouseButtons(createMemoryHistory());
  expect(press(3)).toBe(false);
  followMouseButtons(history);
  history.push("/a");
  expect(press(3)).toBe(true);
  expect(line()).toBe("[/]");
  expect(press(4)).toBe(true);
  expect(line()).toBe("[/a]");
  expect(press(0)).toBe(false);
});
