import type { QueryClient } from "@tanstack/react-query";
import { Minus, Square, X } from "lucide-react";
import type { ComponentType } from "react";
import { expect, fn, screen, waitFor, within, type UserEventObject } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import { dragging } from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import { textOf, writingOn, type Loaded } from "../../.storybook/page-story.ts";
import { whileHeld } from "../../.storybook/pointer.ts";
import preview from "../../.storybook/preview.tsx";
import { ids, seedSidebar } from "../../.storybook/sidebar-data.ts";
import { tabAddresses, withTabs } from "../../.storybook/window-tabs.ts";
import { specPage } from "../chats/chat-samples.ts";
import { host } from "../host.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { samplePage } from "../pages/page-samples.ts";
import { useSidebar } from "./sidebar-store.ts";

// The line of tabs in a window of the desktop app, over the whole app. That a link opens in one
// by Ctrl+click is the desktop window's doing: e2e/windows.spec.ts.

const compost = samplePage("9a000000-0000-4000-8000-0000000000b1", "Compost", 100, { icon: "🍂" });
const beans = samplePage("9a000000-0000-4000-8000-0000000000b2", "Beans by the fence", 200);
const workspace = `/projects/loom/workspaces/${ids.idle}`;

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

/** Around the story's own page: the sidebar, and Pages that tabs lead to. */
const seedPages = (queryClient: QueryClient) => {
  const undo = seedSidebar(queryClient);
  queryClient.setQueryData(pagesQuery.queryKey, [specPage, compost, beans]);
  return undo;
};
const atTheProject = (...behind: string[]) => ({
  ...appAt("/projects/loom"),
  beforeEach: [seeded(seedPages), withTabs(...behind)],
});
type Canvas = ReturnType<typeof within>;
const line = async (canvas: Canvas) => within(await canvas.findByRole("tablist", { name: "Tabs" }));
const names = async (canvas: Canvas) =>
  (await line(canvas)).getAllByRole("tab").map((tab) => tab.title);
const shownTab = async (canvas: Canvas) =>
  (await line(canvas)).getByRole("tab", { selected: true });
const heading = (canvas: Canvas, name: string | RegExp) =>
  canvas.findByRole("heading", { name, level: 1 });

/** Right-clicks one where it stands, and answers with its menu. */
const menuOf = async (canvas: Canvas, userEvent: UserEventObject, name: RegExp) => {
  const target = (await line(canvas)).getByRole("tab", { name });
  const { left, bottom } = target.getBoundingClientRect();
  const coords = { clientX: left + 24, clientY: bottom - 12 };
  await userEvent.pointer({ keys: "[MouseRight]", target, coords });
  return within(await screen.findByRole("menu"));
};

/** Each with its place's icon and its name, the one that shows on the page's own ground. */
export const SeveralTabs = meta.story({
  ...atTheProject(`/pages/${compost.id}`, `/pages/${beans.id}`, workspace),
  play: async ({ canvas, userEvent }) => {
    await heading(canvas, "loom-reimagined");
    await expect(await names(canvas)).toEqual([
      "loom-reimagined",
      "Compost",
      "Beans by the fence",
      "Rename the Chat page",
    ]);
    await userEvent.click((await line(canvas)).getByRole("tab", { name: /Rename the Chat page/ }));
    await expect(await heading(canvas, "Rename the Chat page")).toBeVisible();
    await expect(await shownTab(canvas)).toHaveAttribute("title", "Rename the Chat page");
    // Its own steps: it has none yet, whatever the others have.
    await expect(canvas.getByRole("button", { name: "Back" })).toBeDisabled();
    await userEvent.click((await line(canvas)).getByRole("tab", { name: /loom-reimagined/ }));
    await heading(canvas, "loom-reimagined");
    for (const tab of (await line(canvas)).getAllByRole("tab")) {
      await expect(tab.querySelector("svg, [data-initial], [aria-hidden]")).toBeVisible();
    }
  },
});

const held = atTheProject(`/pages/${compost.id}`, workspace);
/** Held over another one: its copy is a tab of its own, as high as the line, and they make room. */
export const Dragged = meta.story({
  ...held,
  parameters: { ...held.parameters, ...whileHeld },
  play: async ({ canvas }) => {
    await heading(canvas, "loom-reimagined");
    const [first, second] = (await line(canvas)).getAllByRole("tab");
    const { height } = second!.getBoundingClientRect();
    await dragging(second!, first!, { x: 30, y: 24 }).over();
    const copy = document.querySelector("[data-slot=lifted] [role=tab]")!;
    await expect(copy.getBoundingClientRect().height).toBeCloseTo(height, 0);
    await expect(getComputedStyle(copy).boxShadow).not.toBe("none");
  },
});

/** A new window has one, which has no Close: that is the window's own. */
export const OneTab = meta.story({
  ...atTheProject(),
  play: async ({ canvas }) => {
    await heading(canvas, "loom-reimagined");
    const tab = await shownTab(canvas);
    await expect(tab.querySelector("[data-close]")).toBeNull();
  },
});

/** Back and Forward go through the steps of the tab that shows, and no further. */
export const EachWithItsOwnSteps = meta.story({
  ...atTheProject(workspace),
  play: async ({ canvas, userEvent }) => {
    await heading(canvas, "loom-reimagined");
    const nav = within(canvas.getByRole("navigation", { name: "Sidebar" }));
    await userEvent.click(nav.getByRole("link", { name: "Settings" }));
    await heading(canvas, "Settings");
    await expect(await names(canvas)).toEqual(["Settings", "Rename the Chat page"]);
    const [back, forward] = ["Back", "Forward"].map((name) => canvas.getByRole("button", { name }));
    await userEvent.click((await line(canvas)).getAllByRole("tab")[1]!);
    await heading(canvas, "Rename the Chat page");
    await expect(back).toBeDisabled();
    await userEvent.click((await line(canvas)).getAllByRole("tab")[0]!);
    await heading(canvas, "Settings");
    await userEvent.click(back!);
    await heading(canvas, "loom-reimagined");
    await expect(forward).toBeEnabled();
    await userEvent.click(forward!);
    await heading(canvas, "Settings");
    await expect(await names(canvas)).toEqual(["Settings", "Rename the Chat page"]);
  },
});

/** "+" opens Home in a tab that shows; its "✕", the middle button and Delete close one. */
export const OpeningAndClosing = meta.story({
  ...atTheProject(workspace),
  play: async ({ canvas, userEvent }) => {
    await heading(canvas, "loom-reimagined");
    await userEvent.click(canvas.getByRole("button", { name: "New tab" }));
    await waitFor(async () => expect((await shownTab(canvas)).title).toBe("Home"));
    await expect(await names(canvas)).toEqual(["loom-reimagined", "Rename the Chat page", "Home"]);
    await userEvent.click((await shownTab(canvas)).querySelector("[data-close]")!);
    // Without one after it, the one before shows.
    await heading(canvas, "Rename the Chat page");
    await userEvent.pointer({
      keys: "[MouseMiddle]",
      target: (await line(canvas)).getAllByRole("tab")[0]!,
    });
    await waitFor(async () => expect(await names(canvas)).toEqual(["Rename the Chat page"]));
    // The last one stays, with its window.
    (await shownTab(canvas)).focus();
    await userEvent.keyboard("{Delete}");
    await expect(await names(canvas)).toEqual(["Rename the Chat page"]);
  },
});

/** The keys a browser has for its tabs, and on the line itself the arrows, with Alt to move one. */
export const ByTheKeyboard = meta.story({
  ...atTheProject(`/pages/${compost.id}`, workspace),
  play: async ({ canvas, userEvent }) => {
    await heading(canvas, "loom-reimagined");
    await userEvent.keyboard("{Control>}{Shift>}{Tab}{/Shift}{/Control}");
    await heading(canvas, "Rename the Chat page");
    await userEvent.keyboard("{Control>}w{/Control}");
    await waitFor(async () => expect(await names(canvas)).toEqual(["loom-reimagined", "Compost"]));
    await userEvent.keyboard("{Control>}{Shift>}t{/Shift}{/Control}");
    await heading(canvas, "Rename the Chat page");
    (await shownTab(canvas)).focus();
    await userEvent.keyboard("{Alt>}{ArrowLeft}{/Alt}");
    await expect(await names(canvas)).toEqual([
      "loom-reimagined",
      "Rename the Chat page",
      "Compost",
    ]);
    await expect(await shownTab(canvas)).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    await heading(canvas, "loom-reimagined");
    await expect(await shownTab(canvas)).toHaveFocus();
    await userEvent.keyboard("{Control>}t{/Control}");
    await heading(canvas, /^Good/);
    await expect((await shownTab(canvas)).title).toBe("Home");
    // The focus is on the one that the keys are about, and stays in the line as that goes.
    await expect(await shownTab(canvas)).toHaveFocus();
    await userEvent.keyboard("{Delete}");
    await heading(canvas, "Compost");
    await expect(await shownTab(canvas)).toHaveFocus();
  },
});

/** Radix hides the page behind an open menu from screen readers and keeps the focus in the menu. */
const underAMenu = {
  a11y: { config: { rules: [{ id: "aria-hidden-focus", enabled: false }] } },
};

/** What a right-click on one offers. */
export const TheMenuOfOne = meta.story({
  ...atTheProject(`/pages/${compost.id}`, workspace),
  parameters: { ...appAt("/projects/loom").parameters, ...underAMenu },
  play: async ({ canvas, userEvent }) => {
    await heading(canvas, "loom-reimagined");
    let menu = await menuOf(canvas, userEvent, /Compost/);
    await userEvent.click(menu.getByRole("menuitem", { name: "Move to a new window" }));
    await expect(host.windows!.open).toHaveBeenCalledExactlyOnceWith(
      `${window.location.origin}/pages/${compost.id}`,
    );
    await waitFor(() => expect(tabAddresses()).toEqual(["/projects/loom", workspace]));
    menu = await menuOf(canvas, userEvent, /Rename the Chat page/);
    await userEvent.click(menu.getByRole("menuitem", { name: /Reopen closed tab/ }));
    await heading(canvas, "Compost");
    menu = await menuOf(canvas, userEvent, /Compost/);
    await expect(menu.getByRole("menuitem", { name: /Close others/ })).toBeVisible();
  },
});

/** Many of them get narrower, and the one that shows keeps room for its name. */
export const ManyTabs = meta.story({
  ...atTheProject(
    ...Array.from({ length: 24 }, (_, at) =>
      at % 3 === 0 ? `/pages/${compost.id}` : at % 3 === 1 ? workspace : `/pages/${beans.id}`,
    ),
  ),
  play: async ({ canvas }) => {
    await heading(canvas, "loom-reimagined");
    const plus = canvas.getByRole("button", { name: "New tab" });
    await expect(plus.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
    await expect((await shownTab(canvas)).getBoundingClientRect().width).toBeGreaterThan(90);
  },
});

/** How wide Windows' own three buttons are. */
const windowButtons = 138;

/** Stands in for the buttons Windows draws over the line's right end. */
const withWindowsButtons = (Story: ComponentType) => (
  <>
    <Story />
    <div
      aria-hidden
      style={{ width: windowButtons }}
      className="pointer-events-none fixed top-0 right-0 z-10 flex h-10 items-center justify-around text-foreground"
    >
      <Minus className="size-4" />
      <Square className="size-3.5" />
      <X className="size-4" />
    </div>
  </>
);

/** As the desktop window on Windows hosts it; returns what undoes it. */
function onWindows(): () => void {
  const root = document.documentElement;
  root.style.setProperty("--window-buttons", `${windowButtons}px`);
  const { titleBar } = host;
  host.titleBar = {
    showAppMenu: fn(async () => {}).mockName("showAppMenu"),
    setLook: fn(async () => {}).mockName("setLook"),
  };
  return () => {
    root.style.removeProperty("--window-buttons");
    host.titleBar = titleBar;
  };
}

const onThePlan = writingOn(specPage);

/**
 * On Windows the line is the title bar, in whose tone the window's own buttons are. A panel
 * beside the page starts under it, and so keeps all of its head.
 */
export const OnWindowsBesideAChat = meta.story({
  ...onThePlan,
  decorators: [withWindowsButtons],
  beforeEach: (context: { loaded: Loaded }) => {
    const undo = [
      onThePlan.beforeEach(context),
      seeded(seedPages)(context),
      withTabs(`/pages/${compost.id}`)(context),
      onWindows(),
    ];
    return () => undo.toReversed().forEach((each) => each?.());
  },
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    const dark = document.documentElement.classList.contains("dark");
    await waitFor(() =>
      expect(host.titleBar!.setLook).toHaveBeenLastCalledWith({
        color: dark ? "#202020" : "#f9f8f7",
        symbolColor: dark ? "#d9d8d5" : "#383734",
        height: 39,
      }),
    );
    await userEvent.click(await canvas.findByRole("button", { name: "Ask Claude" }));
    const chat = await canvas.findByRole("complementary", { name: "Chat" });
    const tabs = await canvas.findByRole("tablist", { name: "Tabs" });
    const under = tabs.closest("[data-title-bar]")!.getBoundingClientRect().bottom;
    await expect(chat.getBoundingClientRect().top).toBe(under);
    const last = within(chat).getAllByRole("button")[0]!.closest("header")!;
    await expect(getComputedStyle(last).paddingRight).toBe("8px");
  },
});

const inCode = appAt("/projects/loom/code");
/** Over Code, whose own tabs are pills on its page; its tab says whose code it is. */
export const OverCode = meta.story({
  ...inCode,
  beforeEach: [seeded(seedPages), withTabs(`/pages/${compost.id}`)],
  play: async ({ canvas }) => {
    await canvas.findByRole("region", { name: "Right sidebar" }, { timeout: 10_000 });
    await expect(await names(canvas)).toEqual(["Code in loom-reimagined", "Compost"]);
  },
});

/** Without the sidebar the line has the whole width. */
export const WithoutTheSidebar = meta.story({
  ...atTheProject(`/pages/${compost.id}`),
  beforeEach: [
    ...atTheProject(`/pages/${compost.id}`).beforeEach,
    () => {
      useSidebar.setState({ hidden: true });
    },
  ],
  play: async ({ canvas }) => {
    await heading(canvas, "loom-reimagined");
    await expect(canvas.queryByRole("navigation", { name: "Sidebar" })).toBeNull();
  },
});

export const InGerman = meta.story({
  ...atTheProject(`/pages/${compost.id}`),
  globals: { language: "de-DE" },
  parameters: { ...appAt("/projects/loom").parameters, ...underAMenu },
  play: async ({ canvas, userEvent }) => {
    await heading(canvas, "loom-reimagined");
    const menu = await menuOf(canvas, userEvent, /Compost/);
    await expect(menu.getByRole("menuitem", { name: /Tab schließen/ })).toBeVisible();
  },
});
