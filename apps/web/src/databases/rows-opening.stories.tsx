import type { PageGlance } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, mocked, screen, spyOn, waitFor, within } from "storybook/test";
import {
  gardenJobs,
  known,
  openFromTable,
  phone,
  table,
  newPage,
  closeOpen,
} from "../../.storybook/database-story.ts";
import {
  areDimmedBy,
  asTheDesktopWindow,
  withWindowsButtons,
} from "../../.storybook/desktop-window.tsx";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import { pressEsc } from "../../.storybook/press-esc.ts";
import preview from "../../.storybook/preview.tsx";
import { withTabs } from "../../.storybook/window-tabs.ts";
import { glanceQuery } from "../pages/glance-query.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { useSideWidth } from "../shell/side-width-store.ts";
import { databasePage, idOf, jobs, tenRows, type SampleView } from "./database-samples.ts";

// The ways a row opens: beside its list, over it in the center, and as a page. Each View has
// one, and the menu over an open row changes it for once or for all of them.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
  beforeEach: () => {
    useSideWidth.setState({ width: null, row: null });
  },
});

const [pruned, mended, ordered] = tenRows.map(({ page }) => page.title) as [string, string, string];

const inView = (view: Omit<SampleView, "name"> = {}) =>
  gardenJobs({ views: [{ name: "Jobs", ...view }] });
const onCalendar = inView({ layout: "calendar", on: jobs.due.id });
const inCenter = inView({ opens: "center" });

const center = (canvas: Canvas) => canvas.findByRole("dialog", { name: "Row" });
const beside = (canvas: Canvas) => canvas.findByRole("complementary", { name: "Row" });
const isClosed = (canvas: Canvas) =>
  waitFor(() => expect(canvas.queryByRole("dialog", { name: "Row" })).toBeNull());
const shows = (place: HTMLElement, title: string) =>
  waitFor(() =>
    expect(within(place).getByRole("textbox", { name: "Page title" })).toHaveValue(title),
  );
const viewNow = (loaded: Loaded) => known(loaded).setup.views[0]!;

type Clicks = { click: (at: Element) => Promise<void> };
type Keys = { keyboard: (keys: string) => Promise<void> };
const openMenu = async (place: HTMLElement, userEvent: Clicks) => {
  await userEvent.click(within(place).getByRole("button", { name: "How it opens" }));
  return screen.findByRole("menu");
};
const pick = async (name: string | RegExp, userEvent: Clicks) =>
  userEvent.click(await screen.findByRole("menuitem", { name }));
/** Picks in a menu that another one leads to. */
const pickWithin = async (
  menu: string | RegExp,
  name: string | RegExp,
  userEvent: Clicks & Keys,
) => {
  (await screen.findByRole("menuitem", { name: menu })).focus();
  await userEvent.keyboard("{ArrowRight}");
  const all = await waitFor(async () => {
    const menus = screen.getAllByRole("menu");
    await expect(menus).toHaveLength(2);
    return menus;
  });
  await userEvent.click(within(all.at(-1)!).getByRole("menuitem", { name }));
};

/** A calendar needs all its room, so its rows open over it. Esc goes back to the row's day. */
export const OverACalendar = meta.story({
  ...onCalendar,
  play: async ({ canvas, userEvent, step }) => {
    const panel = await canvas.findByRole("tabpanel", { name: "Jobs" });
    const link = await within(panel).findByRole("link", {
      name: new RegExp(mended),
    });
    await userEvent.click(link);
    const place = await center(canvas);
    await shows(place, mended);
    await expect(place).toContainElement(document.activeElement as HTMLElement);
    await expect(link.closest("[inert]")).not.toBeNull();
    await step("On to the next one, which opens the same way", async () => {
      await userEvent.click(within(place).getByRole("button", { name: "Next row" }));
      await waitFor(() =>
        expect(within(place).getByRole("textbox", { name: "Page title" })).not.toHaveValue(mended),
      );
      await userEvent.click(within(place).getByRole("button", { name: "Previous row" }));
      await shows(place, mended);
    });
    await step("Closed, the focus is back in the calendar", async () => {
      await pressEsc();
      await isClosed(canvas);
      await expect(document.querySelector("[inert]")).toBeNull();
      await waitFor(() => expect(link).toHaveFocus());
    });
    await userEvent.click(link);
    await shows(await center(canvas), mended);
  },
});

/** On Windows the window's own buttons, which it can't cover, are dimmed with the page. */
export const InTheDesktopWindow = meta.story({
  ...inCenter,
  decorators: withWindowsButtons,
  beforeEach: (context: { loaded: Loaded }) => {
    const undo = [inCenter.beforeEach(context), withTabs()(context), asTheDesktopWindow()];
    return () => undo.forEach((each) => each?.());
  },
  play: async ({ canvas, userEvent }) => {
    await openFromTable(canvas, userEvent, mended);
    await shows(await center(canvas), mended);
    await areDimmedBy(0.3);
    await pressEsc();
    await isClosed(canvas);
    await areDimmedBy(0);
    await openFromTable(canvas, userEvent, mended);
    await shows(await center(canvas), mended);
    await areDimmedBy(0.3);
  },
});

const inGallery = inView({ layout: "gallery", shown: [jobs.due.id] });
export const OverAGallery = meta.story({
  ...inGallery,
  beforeEach: (context: { loaded: Loaded }) => {
    for (const { page } of tenRows) {
      const glance: PageGlance = { id: page.id, picture: null, words: "" };
      (context.loaded.queryClient as QueryClient).setQueryData(glanceQuery(page).queryKey, glance);
    }
    return inGallery.beforeEach(context);
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("link", { name: new RegExp(`^${pruned}`) }));
    await shows(await center(canvas), pruned);
  },
});

/** All the ways, with a tick at the one that counts now. */
export const TheMenu = meta.story({
  ...onCalendar,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("link", { name: new RegExp(mended) }));
    const menu = await openMenu(await center(canvas), userEvent);
    const items = within(menu).getAllByRole("menuitem");
    await expect(items.map(({ textContent }) => textContent)).toEqual([
      "Side panel",
      "Centered",
      "Full page",
      "New tab",
      "Always in “Jobs”",
    ]);
    await expect(within(items[1]!).getByLabelText("Now")).toBeVisible();
  },
});

/** For this once: the View stays as it is, and so does the row it shows. */
export const TurnedToTheSide = meta.story({
  ...inCenter,
  play: async ({ canvas, userEvent, loaded, step }) => {
    await openFromTable(canvas, userEvent, mended);
    await openMenu(await center(canvas), userEvent);
    await pick("Side panel", userEvent);
    const side = await beside(canvas);
    await shows(side, mended);
    await isClosed(canvas);
    await expect(viewNow(loaded).opens).toBe("center");
    await step("The next one stays there", async () => {
      await userEvent.click(within(side).getByRole("button", { name: "Next row" }));
      await shows(await beside(canvas), ordered);
    });
    await step("And back to the center", async () => {
      await openMenu(await beside(canvas), userEvent);
      await pick("Centered", userEvent);
      await shows(await center(canvas), ordered);
    });
  },
});

/** What is picked there counts for every row of the View from then on. */
export const AlwaysInItsView = meta.story({
  ...inView(),
  play: async ({ canvas, userEvent, loaded }) => {
    await openFromTable(canvas, userEvent, pruned);
    await openMenu(await beside(canvas), userEvent);
    await pickWithin("Always in “Jobs”", "Centered", userEvent);
    await waitFor(() => expect(viewNow(loaded).opens).toBe("center"));
    await openFromTable(canvas, userEvent, mended);
    await shows(await center(canvas), mended);
  },
});

/** The usual way of a layout is none of the View's own, so that it goes along with that. */
export const SetInTheView = meta.story({
  ...inCenter,
  play: async ({ canvas, userEvent, loaded }) => {
    await table(canvas);
    const more = canvas.getByRole("button", { name: "More for the View Jobs" });
    await userEvent.click(more);
    await pickWithin("Open rows", "Side panel", userEvent);
    await waitFor(() => expect(viewNow(loaded).opens).toBeNull());
    await userEvent.click(more);
    (await screen.findByRole("menuitem", { name: "Open rows" })).focus();
    await userEvent.keyboard("{ArrowRight}");
    await screen.findByRole("menuitem", { name: /^Full page/ });
  },
});

export const AsAPage = meta.story({
  ...inView({ opens: "page" }),
  play: async ({ canvas, userEvent }) => {
    await openFromTable(canvas, userEvent, mended);
    await waitFor(() => expect(canvas.queryByRole("table")).toBeNull());
    await expect(await canvas.findByRole("textbox", { name: "Page title" })).toHaveValue(mended);
  },
});

/** The row's own address, in a tab beside this one. */
export const InANewTab = meta.story({
  ...inCenter,
  beforeEach: (context: { loaded: Loaded }) => {
    const undo = inCenter.beforeEach(context);
    spyOn(window, "open").mockReturnValue(null);
    return undo;
  },
  play: async ({ canvas, userEvent }) => {
    await openFromTable(canvas, userEvent, mended);
    await openMenu(await center(canvas), userEvent);
    await pick("New tab", userEvent);
    const [address] = mocked(window.open).mock.calls[0]!;
    await expect(new URL(String(address)).pathname).toBe(`/pages/${idOf("ba", 2)}`);
    await center(canvas);
  },
});

/** A press beside it closes it, but not one that only ends there, nor one that closes a menu. */
export const PressedBeside = meta.story({
  ...inCenter,
  play: async ({ canvas, userEvent, step }) => {
    await openFromTable(canvas, userEvent, mended);
    const place = await center(canvas);
    const under = place.parentElement!;
    await step("Words are selected as far as beside it", async () => {
      await userEvent.pointer([
        {
          keys: "[MouseLeft>]",
          target: within(place).getByRole("heading", { name: "2 of 10" }),
        },
        { target: under },
        { keys: "[/MouseLeft]", target: under },
      ]);
      await center(canvas);
    });
    await userEvent.click(under);
    await isClosed(canvas);
  },
});

/** A panel over it takes the first Esc. */
export const EscGoesStepByStep = meta.story({
  ...inCenter,
  play: async ({ canvas, userEvent }) => {
    await openFromTable(canvas, userEvent, mended);
    const place = await center(canvas);
    await userEvent.click(within(place).getByRole("button", { name: new RegExp(`^Due of`) }));
    await screen.findByRole("dialog", { name: /Due/ });
    await pressEsc();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /Due/ })).toBeNull());
    await shows(await center(canvas), mended);
    await pressEsc();
    await isClosed(canvas);
  },
});

/** A new one opens as the others do, and is written there. */
export const ANewOneOpens = meta.story({
  ...onCalendar,
  play: async ({ canvas, userEvent, loaded }) => {
    await canvas.findByRole("tabpanel", { name: "Jobs" });
    await userEvent.click(canvas.getByRole("button", { name: "New row" }));
    await expect(await newPage(canvas)).toHaveAttribute("role", "dialog");
    await userEvent.keyboard("Bring in the wood");
    await shows(await center(canvas), "Bring in the wood");
    const pages = (loaded.queryClient as QueryClient).getQueryData(pagesQuery.queryKey)!;
    await expect(pages.at(-1)).toMatchObject({ parentId: databasePage.id });
  },
});

const newOnes = (canvas: Canvas) => canvas.queryAllByRole("link", { name: /^Untitled/ });
/** Turned to another way, a new one is still the same; closed as it came, it is gone. */
export const ANewOneTurned = meta.story({
  ...onCalendar,
  play: async ({ canvas, userEvent }) => {
    await canvas.findByRole("tabpanel", { name: "Jobs" });
    const add = canvas.getByRole("button", { name: "New row" });
    await userEvent.click(add);
    await openMenu(await newPage(canvas), userEvent);
    await pick("Side panel", userEvent);
    await beside(canvas);
    await expect(newOnes(canvas)).toHaveLength(1);
    await closeOpen(canvas);
    await waitFor(() => expect(newOnes(canvas)).toHaveLength(0));
    await waitFor(() => expect(add).toHaveFocus());
  },
});

/** Another one takes the place of one that was left as it came. */
export const AnotherNewOne = meta.story({
  ...inView(),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    const add = canvas.getByRole("button", { name: "New row" });
    await userEvent.click(add);
    await newPage(canvas);
    const first = newOnes(canvas)[0]!;
    await userEvent.click(add);
    await waitFor(() => expect(first).not.toBeInTheDocument());
    await newPage(canvas);
    await expect(newOnes(canvas)).toHaveLength(1);
  },
});

/** In a View whose rows open as pages, a new one does too. */
export const ANewPage = meta.story({
  ...inView({ opens: "page" }),
  play: async ({ canvas, userEvent }) => {
    await table(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "New row" }));
    await waitFor(() => expect(canvas.queryByRole("table")).toBeNull());
    const title = await canvas.findByRole("textbox", { name: "Page title" });
    await waitFor(() => expect(title).toHaveFocus());
    await expect(title).toHaveValue("");
    await userEvent.click(canvas.getAllByRole("link", { name: databasePage.title })[0]!);
    await table(canvas);
    await waitFor(() => expect(newOnes(canvas)).toHaveLength(0));
  },
});

export const InASmallWindow = meta.story({
  ...onCalendar,
  globals: { viewport: { value: "small-window" } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("link", { name: new RegExp(mended) }));
    const place = await center(canvas);
    await shows(place, mended);
    const { left, right } = place.getBoundingClientRect();
    await expect(left).toBeGreaterThan(0);
    await expect(right).toBeLessThan(window.innerWidth);
  },
});

/** A phone has no room around it: the row covers the list, whatever the View says. */
export const OnAPhone = meta.story({
  ...inCenter,
  globals: { viewport: phone.viewport },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("link", { name: new RegExp(`^${mended}`) }));
    const place = await beside(canvas);
    await shows(place, mended);
    await expect(place.getBoundingClientRect().width).toBe(window.innerWidth);
    await expect(within(place).queryByRole("button", { name: "How it opens" })).toBeNull();
  },
});

export const InGerman = meta.story({
  ...onCalendar,
  globals: { language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("link", { name: new RegExp(mended) }));
    const place = await canvas.findByRole("dialog", { name: "Zeile" });
    await userEvent.click(within(place).getByRole("button", { name: "Art zu öffnen" }));
    await screen.findByRole("menuitem", { name: "Immer in „Jobs“" });
  },
});
