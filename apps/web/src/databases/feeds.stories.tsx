import type { PageOpening } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, within } from "storybook/test";
import { gardenJobs, phone, newPage } from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { picture, SampleAttachmentServer } from "../attachments/attachment-samples.ts";
import { AttachmentServerContext } from "../attachments/attachment-server.ts";
import { openingQuery } from "../pages/opening-query.ts";
import {
  jobs,
  picked,
  tenRows,
  tenTasks,
  type SampleRow,
  type SampleView,
} from "./database-samples.ts";

// A View as a feed: its rows one under the other, each with the beginning of its Page.

const attachments = new SampleAttachmentServer();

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

const line = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const item = (text: string) => ({ type: "listItem", content: [line(text)] });
/** What the Pages of the first rows begin with; the others are empty. */
const openings: { content: object[]; goesOn?: boolean }[] = [
  {
    content: [
      line(
        "The two at the wall first, while the ladder is out. The old one needs more light in the middle.",
      ),
      picture(1, "trees.jpg", { shown: "medium", caption: "Before" }),
    ],
    goesOn: true,
  },
  {
    content: [
      {
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: "What is needed" }],
      },
      { type: "bulletList", content: [item("Two posts of larch"), item("A bag of cement")] },
      line("Kim has the auger until Friday."),
    ],
  },
];

const asFeed = (
  asked: Partial<SampleView> = {},
  more: Omit<NonNullable<Parameters<typeof gardenJobs>[0]>, "views"> = {},
) => {
  const story = gardenJobs({
    rows,
    properties: [state, size, who, hours, due],
    views: [{ name: "Jobs", layout: "feed", shown: [state.id, who.id, due.id], ...asked }],
    ...more,
  });
  return {
    ...story,
    beforeEach: (context: { loaded: Loaded }) => {
      const queryClient = context.loaded.queryClient as QueryClient;
      for (const [index, { page }] of rows.entries()) {
        const { content = null, goesOn = false } = openings[index] ?? {};
        const doc = content && { type: "doc", content };
        const opening: PageOpening = { id: page.id, doc, goesOn };
        queryClient.setQueryData(openingQuery(page).queryKey, opening);
      }
      return story.beforeEach(context);
    },
  };
};

const feed = (canvas: Canvas) => canvas.findByRole("list", { name: "Jobs" });

/** One can be read where it stands. "Read on" leads to a Page that has more. */
export const AFeed = meta.story({
  ...asFeed(),
  play: async ({ canvas }) => {
    const shown = within(await feed(canvas));
    const fence = await shown.findByRole("document", { name: "Mend the fence" });
    await expect(fence).toHaveTextContent(/Two posts of larch/);
    await expect(shown.getAllByRole("link", { name: /^Read on in/ })).toHaveLength(1);
    // An empty Page has its title and values alone.
    await expect(shown.getAllByRole("document")).toHaveLength(2);
  },
});

export const Coloured = meta.story({
  ...asFeed({ colours: [{ property: state.id, test: "is", value: "done", colour: "green" }] }),
});

/** A new row opens as the others do, and stands on top. */
export const NewRow = meta.story({
  ...asFeed(),
  play: async ({ canvas, userEvent }) => {
    await feed(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "New row" }));
    await newPage(canvas);
    await expect(within(await feed(canvas)).getAllByRole("link")[0]).toHaveTextContent(/^Untitled/);
  },
});

export const NothingFits = meta.story({
  ...asFeed({ filters: [{ property: hours.id, test: "more-than", value: 999 }] }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("No row fits this filter.")).toBeVisible();
  },
});

export const OnAPhone = meta.story({ ...asFeed(), globals: phone });

export const InGerman = meta.story({ ...asFeed(), globals: { language: "de-DE" } });
