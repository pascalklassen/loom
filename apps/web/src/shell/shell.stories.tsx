import type { QueryClient } from "@tanstack/react-query";
import type { Session } from "@loom/contract";
import { applyTheme } from "@loom/ui/lib/document-theme";
import { loomTheme, resolveTheme } from "@loom/ui/lib/theme";
import { Minus, Square, X } from "lucide-react";
import type { ComponentType } from "react";
import { expect, fn, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import { inTheMorning } from "../../.storybook/clock.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import { textOf, writingOn, type Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { ids, seedSidebar } from "../../.storybook/sidebar-data.ts";
import { doctorReportWith } from "../../.storybook/story-data.ts";
import { sampleSessions, specPage } from "../chats/chat-samples.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { host } from "../host.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { orpc } from "../rpc/client.ts";
import { useConnection } from "../rpc/connection.ts";
import { routeTree } from "../routeTree.gen.ts";
import { useRecent } from "./recent-things.ts";
import { useSidebar } from "./sidebar-store.ts";
import { step } from "./trail.ts";

// The frame at an address (`appAt`): the sidebar, the top bar and one page.
// Loom's own router can't be nested, since the framework mocks
// @tanstack/react-router. The tree's own stories are in sidebar.stories.tsx.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
  beforeEach: seeded(seedSidebar),
});

const mod = () => (detectPlatform() === "mac" ? "Meta" : "Control");
const [waiting, idle] = sampleSessions as [Session, Session];
type Canvas = ReturnType<typeof within>;
const crumbs = (canvas: Canvas) => canvas.findByRole("navigation", { name: "Breadcrumb" });
const heading = (canvas: Canvas, name: string) => canvas.findByRole("heading", { name, level: 1 });
/** The same page, in a phone's window. */
const onAPhone = { globals: { viewport: { value: "phone" } } };

/** One page at a time: a row opens its page, and Back and Forward go through them. */
export const GoingThroughPages = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas, userEvent }) => {
    await expect(await heading(canvas, "loom-reimagined")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Back" })).toBeDisabled();
    const nav = within(canvas.getByRole("navigation", { name: "Sidebar" }));
    await userEvent.click(nav.getByRole("link", { name: "Rename the Chat page" }));
    await expect(await heading(canvas, "Rename the Chat page")).toBeVisible();
    // The page before has gone, and the way back up is in the bar.
    await expect(canvas.queryByRole("heading", { name: "loom-reimagined" })).toBeNull();
    await expect(await crumbs(canvas)).toHaveTextContent("loom-reimagined/Rename the Chat page");
    await userEvent.click(within(await crumbs(canvas)).getByRole("link", { name: /^loom/ }));
    await expect(await heading(canvas, "loom-reimagined")).toBeVisible();
    const forward = canvas.getByRole("button", { name: "Forward" });
    await expect(forward).toBeDisabled();
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await expect(await heading(canvas, "Rename the Chat page")).toBeVisible();
    await expect(forward).toBeEnabled();
    await userEvent.click(forward);
    await expect(await heading(canvas, "loom-reimagined")).toBeVisible();
    await expect(forward).toBeDisabled();
    // Going somewhere else drops what was ahead.
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await userEvent.click(canvas.getByRole("link", { name: "Settings" }));
    await expect(await heading(canvas, "Settings")).toBeVisible();
    await expect(forward).toBeDisabled();
  },
});

/** The sidebar hidden: the page has the whole window, a dot says that something waits. */
export const TheSidebarHidden = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Hide the sidebar" }));
    await expect(canvas.queryByRole("navigation", { name: "Sidebar" })).toBeNull();
    await expect(
      canvas.getByRole("button", { name: "Show the sidebar (2 waiting)" }),
    ).toHaveFocus();
    // Kept on this device, for the next time Loom opens here.
    await expect(JSON.parse(localStorage.getItem("loom.sidebar")!)).toMatchObject({
      state: { hidden: true },
    });
  },
});

/** Kept hidden, it starts hidden; "Go to the sidebar" brings it back with the focus in the tree. */
export const TheSidebarBroughtBack = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: () => {
    useSidebar.setState({ hidden: true });
  },
  play: async ({ canvas, userEvent }) => {
    await heading(canvas, "loom-reimagined");
    await expect(canvas.queryByRole("navigation", { name: "Sidebar" })).toBeNull();
    await userEvent.keyboard(`{${mod()}>}k{/${mod()}}`);
    const palette = within(await within(document.body).findByRole("dialog"));
    await userEvent.type(palette.getByRole("combobox"), "Go to the sidebar");
    await userEvent.click(await palette.findByRole("option", { name: /Go to the sidebar/ }));
    const nav = within(await canvas.findByRole("navigation", { name: "Sidebar" }));
    await waitFor(() => expect(nav.getByRole("link", { name: "loom-reimagined" })).toHaveFocus());
  },
});

/** On a phone the sidebar is away in a drawer: the bar has its toggle, Back, and where this is. */
export const TheDrawerShut = meta.story({
  ...appAt(`/projects/loom/workspaces/${ids.idle}`),
  ...onAPhone,
  play: async ({ canvas }) => {
    await expect(await heading(canvas, "Rename the Chat page")).toBeVisible();
    await expect(
      canvas.getByRole("button", { name: "Show the sidebar (2 waiting)" }),
    ).toBeVisible();
    await expect(canvas.queryByRole("navigation", { name: "Sidebar" })).toBeNull();
    // Only the last step fits.
    await expect(within(await crumbs(canvas)).getByText("Rename the Chat page")).toBeVisible();
    await expect(within(await crumbs(canvas)).queryByRole("link")).toBeNull();
  },
});

/** The drawer over the page: the whole sidebar, at a finger's size. */
export const TheDrawerOpen = meta.story({
  ...appAt("/projects/loom"),
  ...onAPhone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /^Show the sidebar/ }));
    const body = within(document.body);
    const sheet = await body.findByRole("dialog", { name: "Sidebar" });
    const drawer = within(sheet);
    await expect(await drawer.findByRole("link", { name: "Rename the Chat page" })).toBeVisible();
    // Nothing in it is picked for the person.
    await expect(sheet).toHaveFocus();
    // It is a drawer, whatever the wide window's sidebar is.
    await expect(useSidebar.getState().hidden).toBe(false);
  },
});

/** Going somewhere shuts the drawer; so does Esc, and the focus goes back to its button. */
export const LeavingTheDrawer = meta.story({
  ...appAt("/projects/loom"),
  ...onAPhone,
  play: async ({ canvas, userEvent }) => {
    const body = within(document.body);
    await userEvent.click(await canvas.findByRole("button", { name: /^Show the sidebar/ }));
    await body.findByRole("dialog", { name: "Sidebar" });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
    const toggle = canvas.getByRole("button", { name: /^Show the sidebar/ });
    await waitFor(() => expect(toggle).toHaveFocus());
    await userEvent.click(toggle);
    const drawer = within(await body.findByRole("dialog", { name: "Sidebar" }));
    await userEvent.click(await drawer.findByRole("link", { name: "Rename the Chat page" }));
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
    await expect(await heading(canvas, "Rename the Chat page")).toBeVisible();
    // So does the row of the page that shows already.
    await userEvent.click(canvas.getByRole("button", { name: /^Show the sidebar/ }));
    const again = within(await body.findByRole("dialog", { name: "Sidebar" }));
    await userEvent.click(await again.findByRole("link", { name: "Rename the Chat page" }));
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
    await expect(await heading(canvas, "Rename the Chat page")).toBeVisible();
  },
});

/** How wide Windows' own three buttons are. */
const windowButtons = 138;

/** The page as the desktop window on Windows hosts it, its buttons' room too; returns what undoes it. */
function asTheDesktopWindow(): () => void {
  const root = document.documentElement;
  root.style.setProperty("--window-buttons", `${windowButtons}px`);
  const browser = host.titleBar;
  host.titleBar = {
    showAppMenu: fn(async () => {}).mockName("showAppMenu"),
    setLook: fn(async () => {}).mockName("setLook"),
  };
  return () => {
    root.style.removeProperty("--window-buttons");
    host.titleBar = browser;
  };
}

/** Stands in for the buttons Windows draws over the bar's right end. */
function WindowsButtons() {
  return (
    <div
      aria-hidden
      style={{ width: windowButtons }}
      className="pointer-events-none fixed top-0 right-0 z-10 flex h-11.5 items-center justify-around text-foreground"
    >
      <Minus className="size-4" />
      <Square className="size-3.5" />
      <X className="size-4" />
    </div>
  );
}

const withWindowsButtons = [
  (Story: ComponentType) => (
    <>
      <Story />
      <WindowsButtons />
    </>
  ),
];

/**
 * The desktop window on Windows, where the top bar is the title bar: a button
 * opens the application menu under itself, and the window's own buttons take
 * the bar's colours and height.
 */
export const InTheDesktopWindow = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: asTheDesktopWindow,
  decorators: withWindowsButtons,
  play: async ({ canvas, userEvent }) => {
    const titleBar = host.titleBar!;
    await heading(canvas, "loom-reimagined");
    const dark = document.documentElement.classList.contains("dark");
    await waitFor(() =>
      expect(titleBar.setLook).toHaveBeenCalledWith({
        color: dark ? "#191919" : "#ffffff",
        symbolColor: dark ? "#d9d8d5" : "#383734",
        height: 46,
      }),
    );
    // Another theme colours them too.
    applyTheme(
      resolveTheme({
        light: { page: "#f6efe0", text: "#43372a" },
        dark: { page: "#211c16", text: "#ddd0ba" },
      }),
    );
    try {
      await waitFor(() =>
        expect(titleBar.setLook).toHaveBeenLastCalledWith({
          color: dark ? "#211c16" : "#f6efe0",
          symbolColor: dark ? "#ddd0ba" : "#43372a",
          height: 46,
        }),
      );
    } finally {
      applyTheme(loomTheme);
    }
    const menu = canvas.getByRole("button", { name: "Application menu" });
    await userEvent.click(menu);
    const { left, bottom } = menu.getBoundingClientRect();
    await expect(titleBar.showAppMenu).toHaveBeenCalledWith({ x: left, y: bottom });
    // The page's own buttons keep clear of the window's.
    const code = within(canvas.getByRole("banner")).getByRole("link", { name: "Code" });
    await expect(code.getBoundingClientRect().right).toBeLessThanOrEqual(
      window.innerWidth - windowButtons,
    );
    // The native menu takes the focus; the shot shows the button at rest.
    menu.blur();
  },
});

const isClearOfTheButtons = async (head: HTMLElement) => {
  for (const button of within(head).getAllByRole("button")) {
    await expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(
      window.innerWidth - windowButtons,
    );
  }
};

const onThePlan = writingOn(specPage);

/** A panel beside the page is as high as the window, so its head is the title bar's end. */
export const AChatInTheDesktopWindow = meta.story({
  ...onThePlan,
  decorators: withWindowsButtons,
  beforeEach: ({ loaded }: { loaded: Loaded }) => {
    const undo = [onThePlan.beforeEach({ loaded }), asTheDesktopWindow()];
    return () => undo.forEach((each) => each?.());
  },
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await userEvent.click(await canvas.findByRole("button", { name: "Ask Claude" }));
    const chat = await canvas.findByRole("complementary", { name: "Chat" });
    const [bar, head] = canvas.getAllByRole("banner") as [HTMLElement, HTMLElement];
    await expect(chat.getBoundingClientRect().top).toBe(0);
    await isClearOfTheButtons(head);
    // The top bar ends at the panel, and has its own buttons up to there.
    const last = within(bar).getAllByRole("button").at(-1)!;
    await expect(
      chat.getBoundingClientRect().left - last.getBoundingClientRect().right,
    ).toBeLessThan(16);
  },
});

/** In Code the sections go to a line of their own there. */
export const CodeInTheDesktopWindow = meta.story({
  ...appAt("/projects/loom/code"),
  beforeEach: asTheDesktopWindow,
  decorators: withWindowsButtons,
  play: async ({ canvas }) => {
    const side = await canvas.findByRole("region", { name: "Right sidebar" }, { timeout: 10_000 });
    const hide = within(side).getByRole("button", { name: "Hide the right sidebar" });
    const files = within(side).getByRole("button", { name: "Files" });
    await expect(side.getBoundingClientRect().top).toBe(0);
    const [first, second] = [hide, files].map((each) => each.getBoundingClientRect());
    await expect(second!.top).toBeGreaterThanOrEqual(first!.bottom);
    // In the middle of the title bar, as the window's own buttons are.
    await expect((first!.top + first!.bottom) / 2).toBe(23);
  },
});

/** A browser's window has its own menu, so the bar has no button for one. */
export const InABrowser = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas }) => {
    await heading(canvas, "loom-reimagined");
    await expect(canvas.queryByRole("button", { name: "Application menu" })).toBeNull();
  },
});

/** The live connection drops. The bar says so after three seconds, and nothing under it moves. */
async function dropped(canvas: Canvas): Promise<HTMLElement> {
  const title = await heading(canvas, "loom-reimagined");
  const code = within(canvas.getByRole("banner")).getByRole("link", { name: "Code" });
  const before = [title, code].map((each) => each.getBoundingClientRect().toJSON());
  useConnection.setState({ open: false });
  const droppedAt = performance.now();
  const notice = await canvas.findByText(lostWords);
  await expect(performance.now() - droppedAt).toBeGreaterThan(2_900);
  await expect(notice.closest("[role=status]")).toBeVisible();
  await expect([title, code].map((each) => each.getBoundingClientRect().toJSON())).toEqual(before);
  return notice;
}
const lostWords = "Connection lost, trying again…";

/** In a wide window the notice is in the bar, before the page's own buttons. */
export const TheConnectionLost = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas }) => {
    const notice = await dropped(canvas);
    const bar = canvas.getByRole("banner").getBoundingClientRect();
    await expect(notice.getBoundingClientRect().bottom).toBeLessThanOrEqual(bar.bottom);
  },
});

/** On a phone the bar has no room: the notice hangs below it. */
export const TheConnectionLostOnAPhone = meta.story({
  ...appAt("/projects/loom"),
  ...onAPhone,
  play: async ({ canvas }) => {
    const notice = await dropped(canvas);
    const bar = canvas.getByRole("banner").getBoundingClientRect();
    await expect(notice.getBoundingClientRect().top).toBeGreaterThanOrEqual(bar.bottom);
  },
});

/** The connection is back: the notice goes. One that is back sooner says nothing. */
export const TheConnectionBack = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas }) => {
    await dropped(canvas);
    useConnection.setState({ open: true });
    await waitFor(() => expect(canvas.queryByText(lostWords)).toBeNull());
    useConnection.setState({ open: false });
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    useConnection.setState({ open: true });
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    await expect(canvas.queryByText(lostWords)).toBeNull();
  },
});

/** Mod+Comma opens Settings, Mod+K the palette. */
export const FromTheKeyboard = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas, userEvent }) => {
    await heading(canvas, "loom-reimagined");
    await userEvent.keyboard(`{${mod()}>}[Comma]{/${mod()}}`);
    await expect(await heading(canvas, "Settings")).toBeVisible();
    const body = within(document.body);
    await userEvent.keyboard(`{${mod()}>}k{/${mod()}}`);
    await expect(await body.findByRole("dialog")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
  },
});

/** The Inbox and its live count; a chat opens in its place, and Back returns to the list. */
export const TheInbox = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: ({ loaded }) => {
    (loaded.queryClient as QueryClient).setQueryData(sessionsQuery.queryKey, sampleSessions);
  },
  play: async ({ canvas, loaded, userEvent }) => {
    const nav = within(await canvas.findByRole("navigation", { name: "Sidebar" }));
    await userEvent.click(nav.getByRole("link", { name: "Inbox (1 waiting)" }));
    await expect(await heading(canvas, "Inbox")).toBeVisible();
    const list = await canvas.findByRole("list", { name: "Waiting for you" });

    // Another Session starts waiting: the count and the list follow, and it is announced.
    (loaded.queryClient as QueryClient).setQueryData(
      sessionsQuery.queryKey,
      sampleSessions.map((session) =>
        session.id === idle.id ? { ...session, state: "needs-you" as const } : session,
      ),
    );
    await expect(await nav.findByRole("link", { name: "Inbox (2 waiting)" })).toBeVisible();
    await expect(canvas.getByText("2 waiting for you")).toHaveAttribute("role", "status");
    await waitFor(() => expect(within(list).getAllByRole("article")).toHaveLength(2));

    const item = within(list).getByRole("article", { name: waiting.title });
    await userEvent.click(within(item).getByRole("link"));
    await expect(await heading(canvas, waiting.title)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await expect(await canvas.findByRole("list", { name: "Waiting for you" })).toBeVisible();
  },
});

/** Settings, from the bottom of the sidebar. Its sections are in settings-page.stories.tsx. */
export const TheSettingsPage = meta.story({
  ...appAt("/projects/loom"),
  play: async ({ canvas, userEvent }) => {
    const nav = within(await canvas.findByRole("navigation", { name: "Sidebar" }));
    await userEvent.click(nav.getByRole("link", { name: "Settings" }));
    await expect(await heading(canvas, "Settings")).toBeVisible();
    await expect(nav.getByRole("link", { name: "Settings" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(
      within(canvas.getByRole("main"))
        .getAllByRole("heading", { level: 2 })
        .map((each) => each.textContent),
    ).toEqual([
      "Theme",
      "Appearance",
      "Language",
      "Numbers and dates",
      "Keyboard",
      "Worktrees",
      "Photos",
      "Backups",
      "Export",
      "Devices",
      "Remote access",
      "Doctor",
    ]);
  },
});

/** Loom opens on Home, whatever showed last; what was opened there is on a card. */
export const OpeningOnHome = meta.story({
  ...appAt("/"),
  beforeEach: [
    inTheMorning,
    () => {
      useRecent.setState({ keys: [step.workspace(ids.idle), step.project("sold")] });
    },
  ],
  play: async ({ canvas, userEvent }) => {
    await expect(await heading(canvas, "Good morning")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Back" })).toBeDisabled();
    await expect(await crumbs(canvas)).toHaveTextContent("Home");
    const recent = within(canvas.getByRole("list", { name: "Recent" }));
    // The Project that was removed since isn't.
    await expect(recent.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "Rename the Chat page",
    ]);
    // What opens next is the first card.
    await userEvent.click(canvas.getByRole("link", { name: "loom-docs" }));
    await expect(await heading(canvas, "loom-docs")).toBeVisible();
    await userEvent.click(canvas.getByRole("link", { name: "Home" }));
    await expect(
      within(await canvas.findByRole("list", { name: "Recent" }))
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["loom-docs", "Rename the Chat page"]);
  },
});

const withoutProjects = (queryClient: QueryClient) =>
  queryClient.setQueryData(projectsQuery.queryKey, []);
const missingWords = "Something Loom needs is missing";

/** A new Loom that has everything it needs: it asks for a Project, and says nothing else. */
export const ANewLoom = meta.story({
  ...appAt("/"),
  beforeEach: seeded(withoutProjects),
  play: async ({ canvas }) => {
    await expect(await heading(canvas, "What is your first Project called?")).toBeVisible();
    await expect(
      within(canvas.getByRole("main")).getByRole("button", { name: "Create Project" }),
    ).toBeVisible();
    await expect(canvas.queryByText(missingWords)).toBeNull();
  },
});

const noClaude = doctorReportWith(
  {
    id: "claude",
    title: "Claude Code",
    status: "fail",
    detail: "Loom can't find `claude` on the PATH.",
    fix: "Install Claude Code (https://claude.com/claude-code), then restart Loom.",
    action: null,
  },
  {
    id: "claude-sign-in",
    title: "Claude Code sign-in",
    status: "fail",
    detail: "Claude Code isn't installed, so it can't be signed in.",
    fix: "Install Claude Code first.",
    action: null,
  },
  // Loom can work without it, so only Settings says so.
  {
    id: "gh",
    title: "GitHub CLI",
    status: "fail",
    detail: "Loom can't find `gh` on the PATH.",
    fix: "Install the GitHub CLI (https://cli.github.com), then run `gh auth login`.",
    action: null,
  },
);
const withoutClaude = (queryClient: QueryClient) =>
  queryClient.setQueryData(orpc.doctor.run.queryKey(), noClaude);

/** A new Loom without Claude Code says so with the fix; every check is one press away. */
export const SomethingMissing = meta.story({
  ...appAt("/"),
  beforeEach: seeded((queryClient) => {
    withoutProjects(queryClient);
    withoutClaude(queryClient);
  }),
  play: async ({ canvas }) => {
    await expect(await heading(canvas, "What is your first Project called?")).toBeVisible();
    const missing = canvas.getByRole("region", { name: missingWords });
    await expect(within(missing).getAllByRole("listitem")).toHaveLength(1);
    await expect(missing).toHaveTextContent("Install Claude Code");
    await expect(
      within(missing).getByRole("link", { name: "https://claude.com/claude-code" }),
    ).toHaveAttribute("href", "https://claude.com/claude-code");
    await expect(within(missing).getByRole("button", { name: "Check again" })).toBeEnabled();
    await expect(within(missing).getByRole("link", { name: "See every check" })).toBeVisible();
  },
});

/** The same on a phone. */
export const SomethingMissingOnAPhone = meta.story({
  ...SomethingMissing.input,
  ...onAPhone,
});

/** A Loom that opens on another page says so there, until the person goes on from it. */
export const SomethingMissingWhereLoomOpens = meta.story({
  ...appAt("/projects/loom"),
  beforeEach: seeded(withoutClaude),
  play: async ({ canvas, userEvent }) => {
    await expect(await heading(canvas, "loom-reimagined")).toBeVisible();
    const missing = canvas.getByRole("region", { name: missingWords });
    await userEvent.click(within(missing).getByRole("link", { name: "See every check" }));
    await expect(await heading(canvas, "Settings")).toBeVisible();
    await expect(canvas.queryByText(missingWords)).toBeNull();
    await expect(canvas.getByText("3 of 8 need attention.")).toBeVisible();
    await waitFor(() =>
      expect(
        canvas.getByRole("heading", { name: "Doctor" }).getBoundingClientRect().top,
      ).toBeLessThan(window.innerHeight / 2),
    );
  },
});

/** An address from an older Loom, which must land on the page it meant. */
const oldAddress = (address: string, title: string) => ({
  ...appAt(address),
  play: async ({ canvas }: { canvas: Canvas }) => {
    await expect(await heading(canvas, title)).toBeVisible();
    // Replaced, so Back doesn't land on it again.
    await expect(canvas.getByRole("button", { name: "Back" })).toBeDisabled();
  },
});

/** A notification's, which named a Chat beside its Project. */
export const AnOldNotification = meta.story(
  oldAddress(`/projects/loom?thread=${idle.id}`, idle.title),
);

/** The Needs-you page's, where the installed app starts. */
export const TheOldNeedsYouLink = meta.story(oldAddress("/needs-you", "Inbox"));

/** The Projects page's, where Loom once opened: Home. */
export const TheOldProjectsPage = meta.story({
  ...oldAddress("/projects", "Good morning"),
  beforeEach: inTheMorning,
});

/** Doctor's, once a page: its section in Settings, scrolled to. */
export const TheOldDoctorPage = meta.story({
  ...appAt("/doctor"),
  play: async ({ canvas }) => {
    await expect(await heading(canvas, "Settings")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Back" })).toBeDisabled();
    const doctor = canvas.getByRole("heading", { name: "Doctor", level: 2 });
    await waitFor(() =>
      expect(doctor.getBoundingClientRect().top).toBeLessThan(window.innerHeight / 2),
    );
  },
});

/** An address that names no place says so, inside the frame. */
export const NotFound = meta.story({
  // Bound to the root: no route matches, so `appAt` can't name one.
  parameters: { tanstack: { router: { route: routeTree, path: "/nowhere" as "/" } } },
  play: async ({ canvas }) => {
    await expect(await heading(canvas, "Nothing here")).toBeVisible();
    await expect(await crumbs(canvas)).toHaveTextContent(/^Nothing here$/);
    await expect(canvas.getByRole("navigation", { name: "Sidebar" })).toBeVisible();
    await expect(canvas.getByRole("link", { name: "Go to Home" })).toBeVisible();
  },
});

/** So does one whose Workspace has gone; its Project is still a press away. */
export const AWorkspaceThatHasGone = meta.story({
  ...appAt("/projects/loom/workspaces/00000000-0000-4000-8000-000000000000"),
  play: async ({ canvas }) => {
    await expect(await heading(canvas, "Nothing here")).toBeVisible();
    // The way ends in the place itself, and its Project leads back up.
    const way = await crumbs(canvas);
    await expect(way).toHaveTextContent("loom-reimagined/Nothing here");
    await expect(within(way).getByRole("link", { name: "loom-reimagined" })).toBeVisible();
    await expect(within(way).getByText("Nothing here")).toHaveAttribute("aria-current", "page");
    const nav = within(canvas.getByRole("navigation", { name: "Sidebar" }));
    await expect(nav.getByRole("link", { name: "loom-reimagined" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  },
});
