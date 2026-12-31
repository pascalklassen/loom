// A window of the desktop app with tabs, for stories of the whole app.

import type { AnyRouter } from "@tanstack/react-router";
import { fn } from "storybook/test";
import { host } from "../src/host.ts";
import {
  addressOf,
  openTab,
  tabsHistory,
  useWindowTabs,
  withoutTabs,
} from "../src/shell/window-tabs.ts";

/**
 * A `beforeEach` that gives the story's window tabs: one with the page the story is at, which
 * shows, and one behind it for each of these addresses.
 */
export const withTabs =
  (...behind: string[]) =>
  (context: object) => {
    const router = (context as { tanstackRouter: AnyRouter }).tanstackRouter;
    const { windows } = host;
    const own = window.location.href;
    // Those a story left that was cut off, as in a reload.
    withoutTabs();
    host.windows = { open: fn(() => {}).mockName("open") };
    // The window's address is the story's own, so its page is a step after that.
    window.history.replaceState(null, "", router.history.location.href);
    router.update({ ...router.options, history: tabsHistory() });
    for (const address of behind) openTab(address, { behind: true });
    return () => {
      withoutTabs();
      host.windows = windows;
      window.history.replaceState(null, "", own);
    };
  };

/** The addresses of the tabs, in their order. */
export const tabAddresses = () => useWindowTabs.getState().tabs.map(addressOf);
