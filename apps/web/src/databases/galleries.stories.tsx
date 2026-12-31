import type { PageGlance, View } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within } from "storybook/test";
import {
  body,
  dragging,
  hasMadeRoom,
  gardenJobs,
  known,
  phone,
  newPage,
} from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { SampleAttachmentServer, sampleId } from "../attachments/attachment-samples.ts";
import { AttachmentServerContext } from "../attachments/attachment-server.ts";
import { glanceQuery } from "../pages/glance-query.ts";
import {
  jobs,
  picked,
  tenRows,
  tenTasks,
  type SampleRow,
  type SampleView,
} from "./database-samples.ts";

// A View as a gallery: its rows as cards, each with a glance at its Page.

const attachments = new SampleAttachmentServer();
attachments.stands.set(sampleId(9), "missing");

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [
    withKeyboardShortcuts,
    (Story) => (
      <AttachmentServerContext value={attachments}>
        <Story />
      </AttachmentServerContext>
    ),
  ],
});

const { state, size } = picked;
const { due, who, hours } = jobs;
const rows: SampleRow[] = tenRows.map(({ page, values }, index) => ({
  page: index === 1 ? { ...page, icon: "🪵" } : page,
  values: { ...values, ...tenTasks[index]!.values },
}));

const picture = (number: number, name: string) => ({ id: sampleId(number), name });
/** What the Pages of the first rows have in them; the others are empty. */
const glances: Omit<PageGlance, "id">[] = [
  { picture: picture(1, "fence.jpg"), words: "Two posts are rotten at the foot." },
  {
    picture: null,
    words:
      "Ask Kim for the long ladder\nThe gutter on the north side is full of leaves again, and the downpipe leaks where it meets the wall. Take the wire brush, and a bucket for what comes out.\nBefore the first frost",
  },
  { picture: picture(3, "shed.jpg"), words: "" },
  { picture: null, words: "Order the seeds." },
  { picture: picture(9, "lost.jpg"), words: "The photo of this one is gone." },
];

const asGallery = (
  asked: Partial<SampleView> = {},
  more: Omit<NonNullable<Parameters<typeof gardenJobs>[0]>, "views"> = {},
) => {
  const shown = more.rows ?? rows;
  const story = gardenJobs({
    rows: shown,
    properties: [state, size, who, hours, due],
    views: [{ name: "Jobs", layout: "gallery", shown: [state.id, due.id], ...asked }],
    ...more,
  });
  return {
    ...story,
    beforeEach: (context: { loaded: Loaded }) => {
      const queryClient = context.loaded.queryClient as QueryClient;
      for (const [index, { page }] of shown.entries()) {
        const { picture: its = null, words = "" } = glances[index] ?? {};
        const glance: PageGlance = { id: page.id, picture: its, words };
        queryClient.setQueryData(glanceQuery(page).queryKey, glance);
      }
      return story.beforeEach(context);
    },
  };
};

const viewNow = (loaded: Loaded): View => known(loaded).setup.views[0]!;
const gallery = (canvas: Canvas) => canvas.findByRole("list", { name: "Jobs" });
const card = async (canvas: Canvas, name: RegExp) =>
  within(await gallery(canvas))
    .getByRole("link", { name })
    .closest("li")!;
const openMore = async (canvas: Canvas, userEvent: { click: (at: Element) => Promise<void> }) =>
  userEvent.click(await canvas.findByRole("button", { name: "More for the View Jobs" }));

/** Each shows the first picture in its Page, else its first words. A picture that is gone leaves its place to those. */
export const AGallery = meta.story({
  ...asGallery(),
  play: async ({ canvas }) => {
    const cards = within(await gallery(canvas)).getAllByRole("listitem");
    await expect(cards).toHaveLength(10);
    await expect(cards[0]!.querySelector("img")).toBeVisible();
    await expect(cards[1]).toHaveTextContent(/long ladder/);
    await waitFor(() => expect(cards[4]).toHaveTextContent(/The photo of this one is gone/));
    // Several stand in one line.
    await expect(cards[1]!.offsetTop).toBe(cards[0]!.offsetTop);
  },
});

export const WithoutPreview = meta.story({
  ...asGallery({ gallery: { size: "small", preview: false } }),
  play: async ({ canvas }) => {
    await expect((await gallery(canvas)).querySelector("img")).toBeNull();
  },
});

export const LargeCards = meta.story({
  ...asGallery({
    gallery: { size: "large", preview: true },
    colours: [{ property: state.id, test: "is", value: "done", colour: "green" }],
  }),
});

/** How large its cards are and whether they have a preview stand in its "…". */
export const SetUpInItsMenu = meta.story({
  ...asGallery(),
  play: async ({ canvas, userEvent, loaded }) => {
    await openMore(canvas, userEvent);
    (await body().findByRole("menuitem", { name: /^Card size/ })).focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(await body().findByRole("menuitem", { name: "Small" }));
    await waitFor(() => expect(viewNow(loaded).gallery).toEqual({ size: "small", preview: true }));
    await openMore(canvas, userEvent);
    await userEvent.click(await body().findByRole("menuitem", { name: /^Preview of the page/ }));
    await waitFor(() => expect(viewNow(loaded).gallery).toEqual({ size: "small", preview: false }));
  },
});

/** Cards go into another order by dragging one in front of another. */
export const Dragged = meta.story({
  ...asGallery(),
  play: async ({ canvas }) => {
    const [first, , third] = within(await gallery(canvas)).getAllByRole("listitem");
    const title = third!.querySelector("a")!.textContent;
    const drag = dragging(third!, first!, { x: 4, y: 20 });
    await drag.over();
    await hasMadeRoom(first!);
    drag.drop();
    await waitFor(async () =>
      expect(within(await gallery(canvas)).getAllByRole("link")[0]).toHaveTextContent(title),
    );
  },
});

/** A new row opens over the cards, of which it is the first. */
export const NewRow = meta.story({
  ...asGallery(),
  play: async ({ canvas, userEvent }) => {
    await gallery(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "New row" }));
    await newPage(canvas);
    await expect(within(await gallery(canvas)).getAllByRole("link")[0]).toHaveTextContent(
      /^Untitled/,
    );
  },
});

export const NothingFits = meta.story({
  ...asGallery({ filters: [{ property: hours.id, test: "more-than", value: 999 }] }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("No row fits this filter.")).toBeVisible();
  },
});

/** Two cards side by side, and of large ones one. */
export const OnAPhone = meta.story({
  ...asGallery(),
  globals: phone,
  play: async ({ canvas }) => {
    const fence = await card(canvas, /Mend the fence/);
    await expect(fence.offsetWidth).toBeLessThan(innerWidth / 2);
  },
});

export const InGerman = meta.story({ ...asGallery(), globals: { language: "de-DE" } });
