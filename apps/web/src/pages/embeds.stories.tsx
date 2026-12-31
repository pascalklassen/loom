import { embedIn, type EmbedAttrs, type PageDoc } from "@loom/pages";
import type { QueryClient } from "@tanstack/react-query";
import { expect, screen, waitFor, within } from "storybook/test";
import {
  openMenu,
  paste,
  serverOf,
  textOf,
  writingOn,
  type Canvas,
  type Loaded,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { blockCodeQuery, drawsViewsQuery } from "../blocks/block-query.ts";
import { habits } from "../blocks/block-samples.ts";
import { idOf } from "../databases/database-samples.ts";
import { seedHistory } from "./history-samples.ts";
import { docOf, line, linked, pageIds, samplePage } from "./page-samples.ts";
import { pagesQuery } from "./pages-query.ts";
import { useShownWebsites } from "./shown-websites.ts";

// Websites in a Page. What stands in the frame here is a sample that Storybook draws
// (.storybook/embed-frame.ts), so no story reaches the internet.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage(pageIds.plan, "Beds for next year", 50);
const phone = { viewport: { value: "phone" } };
const guide = "https://garden.example/raised-beds?from=loom";
const talk = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const embed = (address: string, height: EmbedAttrs["height"] = "medium"): PageDoc => ({
  type: "embed",
  attrs: { address, height },
});
const before = line("How the beds are built:");
const after = line("The boards come in March.");

/** The Page of a story, on a device that shows these websites already. */
function pageWith(
  doc: PageDoc,
  {
    shown = [],
    more,
  }: { shown?: string[]; more?: (queryClient: QueryClient, loaded: Loaded) => void } = {},
) {
  const story = writingOn(page, doc);
  return {
    ...story,
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      useShownWebsites.setState({ addresses: shown });
      const undo = story.beforeEach({ loaded });
      more?.(loaded.queryClient as QueryClient, loaded);
      return () => {
        undo?.();
        useShownWebsites.setState({ addresses: [] });
      };
    },
  };
}

const websitesNow = (loaded: Loaded) =>
  serverOf(loaded, page.id).doc.children.flatMap((block) => embedIn(block) ?? []);
const frame = (canvas: Canvas, site: string) =>
  canvas.queryAllByTitle(site).find(({ tagName }: HTMLElement) => tagName === "IFRAME") as
    | HTMLIFrameElement
    | undefined;
/** What the frame was told to load. */
const loads = (canvas: Canvas, site: string, source: string) =>
  waitFor(() => expect(frame(canvas, site)?.contentDocument?.body.dataset["source"]).toBe(source));
const asks = (canvas: Canvas, site: string) =>
  canvas.findByRole("button", { name: `Show ${site}` });

/** Until the person says so, nobody is contacted: a link and a button stand there. */
export const NotShownYet = meta.story({
  ...pageWith(docOf(before, embed(guide), after)),
  play: async ({ canvas }) => {
    await expect(await asks(canvas, "garden.example")).toBeVisible();
    await expect(frame(canvas, "garden.example")).toBeUndefined();
    const link = canvas.getByRole("link", { name: /garden\.example/ });
    await expect(link).toHaveAttribute("href", guide);
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  },
});

/** A press shows it, and this device knows that from then on. */
export const Shown = meta.story({
  ...pageWith(docOf(before, embed(guide), after)),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await asks(canvas, "garden.example"));
    await loads(canvas, "garden.example", guide);
    await expect(useShownWebsites.getState().addresses).toEqual([guide]);
    // It is no change to the Page.
    await expect(websitesNow(loaded)).toEqual([{ address: guide, height: "medium" }]);
  },
});

/** A video has its own shape, and comes from the address its site has for that. */
export const AVideo = meta.story({
  ...pageWith(docOf(before, embed(talk), after), { shown: [talk] }),
  play: async ({ canvas }) => {
    await loads(canvas, "youtube.com", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    const { width, height } = frame(canvas, "youtube.com")!.getBoundingClientRect();
    await expect(Math.abs(width / height - 16 / 9)).toBeLessThan(0.02);
  },
});

/** "/" asks for the address, and whoever puts one in sees it at once. */
export const PutIn = meta.story({
  ...pageWith(docOf(before, line(""), after)),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    await userEvent.click(text.children[1]!);
    await userEvent.keyboard("/embed{Enter}");
    const list = await canvas.findByRole("listbox", { name: "Address of a website" });
    await expect(await canvas.findByText(/^Paste or type the address/)).toBeVisible();
    await paste(canvas, { "text/plain": talk });
    await expect(await within(list).findByRole("option")).toHaveTextContent("Show youtube.com");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(websitesNow(loaded)).toEqual([{ address: talk, height: "medium" }]));
    await loads(canvas, "youtube.com", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    // The person writes on under it.
    await userEvent.keyboard("Well: ");
    await waitFor(() =>
      expect(serverOf(loaded, page.id).text).toContain("Well: The boards come in March."),
    );
  },
});

/** The code a site gives to copy has the address in it. */
export const PutInByItsCode = meta.story({
  ...pageWith(docOf(before, line(""), after)),
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    await userEvent.click(text.children[1]!);
    await userEvent.keyboard("/website{Enter}");
    await paste(canvas, {
      "text/plain": `<iframe width="560" src="${guide}" allowfullscreen></iframe>`,
    });
    await canvas.findByRole("option", { name: "Show garden.example" });
    await userEvent.keyboard("{Enter}");
    await waitFor(() =>
      expect(websitesNow(loaded)).toEqual([{ address: guide, height: "medium" }]),
    );
  },
});

/** What isn't an address of a website is said so. */
export const NoAddress = meta.story({
  ...pageWith(docOf(before, line(""), after)),
  play: async ({ canvas, userEvent }) => {
    const text = await textOf(canvas);
    await userEvent.click(text.children[1]!);
    await userEvent.keyboard("/embed{Enter}my garden");
    await expect(await canvas.findByText(/^Loom can't show that here/)).toBeVisible();
    await expect(canvas.queryByRole("option")).toBeNull();
  },
});

const itsLink: PageDoc = {
  type: "paragraph",
  content: [{ type: "text", text: "the guide", marks: [{ type: "link", attrs: { href: guide } }] }],
};

/** A link that is all of its line can become the website it leads to. */
export const FromALink = meta.story({
  ...pageWith(docOf(before, itsLink, linked("Or read ", "this", guide))),
  play: async ({ canvas, loaded, userEvent }) => {
    await userEvent.hover(await canvas.findByRole("link", { name: "this" }));
    const card = await canvas.findByRole("group", { name: "Link" });
    await expect(within(card).queryByRole("button", { name: "Show it here" })).toBeNull();
    await userEvent.unhover(canvas.getByRole("link", { name: "this" }));
    await waitFor(() => expect(canvas.queryByRole("group", { name: "Link" })).toBeNull());
    await userEvent.hover(canvas.getByRole("link", { name: "the guide" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Show it here" }));
    await waitFor(() =>
      expect(websitesNow(loaded)).toEqual([{ address: guide, height: "medium" }]),
    );
    await loads(canvas, "garden.example", guide);
  },
});

/** Its menu has its height, and hides it again. */
export const HigherAndHidden = meta.story({
  ...pageWith(docOf(before, embed(guide), after), { shown: [guide] }),
  play: async ({ canvas, loaded, userEvent }) => {
    await loads(canvas, "garden.example", guide);
    const was = frame(canvas, "garden.example")!.clientHeight;
    await openMenu(canvas, "garden.example");
    await expect(await screen.findByRole("menuitem", { name: "Height" })).toBeVisible();
    await userEvent.keyboard("{ArrowDown}{ArrowRight}");
    await userEvent.click(await screen.findByRole("menuitem", { name: "High" }));
    await waitFor(() => expect(websitesNow(loaded)).toEqual([{ address: guide, height: "high" }]));
    await waitFor(() => expect(frame(canvas, "garden.example")!.clientHeight).toBeGreaterThan(was));
    await openMenu(canvas, "garden.example");
    await userEvent.click(await screen.findByRole("menuitem", { name: "Hide the website" }));
    await expect(await asks(canvas, "garden.example")).toBeVisible();
    await expect(frame(canvas, "garden.example")).toBeUndefined();
  },
});

const week = samplePage(idOf("ba", 9400), "Habits this week", 10, { block: true });
/** It gives way to a Custom block, which could tell it what is in its rows. */
export const BesideACustomBlock = meta.story({
  ...pageWith(docOf(before, embed(guide), { type: "customBlock", attrs: { block: week.id } }), {
    shown: [guide],
    more: (queryClient) => {
      queryClient.setQueryData(pagesQuery.queryKey, [page, week]);
      queryClient.setQueryData(blockCodeQuery(week).queryKey, habits);
      queryClient.setQueryData(drawsViewsQuery(week.id).queryKey, []);
    },
  }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/while a Custom block runs beside it/)).toBeVisible();
    await waitFor(() => expect(frame(canvas, "Habits this week")).toBeDefined());
    await expect(frame(canvas, "garden.example")).toBeUndefined();
  },
});

/** An old Version has it as the Page does, and no menu. */
export const InAnOldVersion = meta.story({
  ...pageWith(docOf(before, embed(guide), after), {
    shown: [guide],
    more: (queryClient, loaded) =>
      seedHistory(queryClient, page, serverOf(loaded, page.id), [
        {
          at: new Date("2026-12-12T09:00"),
          content: { title: page.title, doc: docOf(before, embed(guide)) },
        },
        {
          at: new Date("2026-12-14T09:00"),
          content: { title: page.title, doc: docOf(before, embed(guide), after) },
        },
      ]),
  }),
  play: async ({ canvas, userEvent }) => {
    const [bar] = await canvas.findAllByRole("banner");
    await userEvent.click(await within(bar!).findByRole("button", { name: /^More for/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "History" }));
    const beside = await canvas.findByRole("complementary", { name: "History" });
    const day = await within(beside).findByRole("region", { name: "Sat, 12 Dec" });
    await userEvent.click(within(day).getByRole("button"));
    const version = within(await canvas.findByRole("region", { name: "An old Version" }));
    await expect(await version.findByRole("link", { name: /garden\.example/ })).toBeVisible();
    await expect(version.getByTitle("garden.example")).toBeVisible();
    await expect(version.queryByRole("button", { name: "More for garden.example" })).toBeNull();
  },
});

/** On a phone, one that shows and one that is asked for, whose address is long. */
export const OnAPhone = meta.story({
  ...pageWith(docOf(before, embed(talk), embed(`${guide}&${"soil-".repeat(20)}`), after), {
    shown: [talk],
  }),
  globals: phone,
  play: async ({ canvas }) => {
    await loads(canvas, "youtube.com", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    await expect(await asks(canvas, "garden.example")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "More for youtube.com" })).toBeVisible();
    const main = canvas.getByRole("main");
    await expect(main.scrollWidth).toBe(main.clientWidth);
  },
});

/** In German, on a phone. */
export const InGerman = meta.story({
  ...pageWith(docOf(before, embed(guide), line(""))),
  globals: { language: "de-DE", ...phone },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("button", { name: "garden.example zeigen" }),
    ).toBeVisible();
    await expect(canvas.getByText(/^Vorher nimmt Loom keinen Kontakt/)).toBeVisible();
  },
});
