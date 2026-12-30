import type { Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, waitFor, within } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import { textOf, writingOn } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { ids } from "../../.storybook/sidebar-data.ts";
import { from, of, withStarted } from "../../.storybook/started-from.ts";
import { orpc } from "../rpc/client.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { docOf, line, pageIds, samplePage } from "./page-samples.ts";

// What a Workspace that is over leaves on the Page it was started from: when it landed and
// as what, folded open to its Result.

const phone = { viewport: { value: "phone" } };
const day = 24 * 60 * 60_000;

const page = samplePage(pageIds.plan, "Make the landing page faster", 20, { icon: "🚀" });
const text = docOf(
  line("Visitors on a phone wait four seconds for the first picture."),
  line("Show the title and the button first, and load the pictures as they come into view."),
);

const words =
  "Pictures on the landing page load as they come into view. The title and the button show first, so a phone has something to read after half a second.";
const landed = (more: Partial<Workspace> = {}): Workspace =>
  from(page, of(ids.landed), {
    title: "Load the pictures late",
    landing: {
      ...of(ids.landed).landing!,
      title: "Load the landing page's pictures late",
      at: Date.now() - day,
    },
    ...more,
  });

const save = fn((_input: unknown): Promise<Workspace> => Promise.reject(new Error("Not set")));

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

/** At the Page, with these started from it. Saving a Result works as it does on the server. */
const at = (...started: Workspace[]) => {
  const story = writingOn(page, text);
  return {
    ...story,
    beforeEach: [
      story.beforeEach,
      withStarted(...started),
      seeded((queryClient) => {
        save.mockReset();
        save.mockImplementation(async (input) => {
          const { workspaceId, text: given } = input as { workspaceId: string; text: string };
          const all = queryClient.getQueryData<Workspace[]>(workspacesQuery.queryKey)!;
          const { result: _, ...rest } = all.find(({ id }) => id === workspaceId)!;
          return given ? { ...rest, result: { state: "written", text: given } } : rest;
        });
        queryClient.setMutationDefaults(orpc.workspace.setResult.mutationKey(), {
          mutationFn: save,
        });
      }),
    ],
  };
};

type Canvas = ReturnType<typeof within>;
type Clicks = { click: (on: Element) => Promise<void> };

async function lineOf(canvas: Canvas): Promise<Canvas> {
  const list = await canvas.findByRole("list", { name: "Workspaces from this Page" });
  // The Page's text is there, so nothing moves the line any more.
  await textOf(canvas);
  return within(within(list).getAllByRole("listitem")[0]!);
}
const foldOf = (row: Canvas) => row.getByRole("button", { name: /^Landed/ });
const fieldOf = (row: Canvas) => row.findByRole("textbox", { name: /changed$/ });
async function opened(canvas: Canvas, userEvent: Clicks): Promise<Canvas> {
  const row = await lineOf(canvas);
  await userEvent.click(foldOf(row));
  return row;
}

/** Folded shut, the line says when it landed and as what. The rest of it opens the Workspace. */
export const Landed = meta.story({
  ...at(landed({ result: { state: "written", text: words } })),
  play: async ({ canvas }) => {
    const row = await lineOf(canvas);
    await expect(foldOf(row)).toHaveAccessibleName("Landed yesterday, #12");
    await expect(foldOf(row)).toHaveAttribute("aria-expanded", "false");
    await expect(row.getByRole("link", { name: "Load the pictures late" })).toBeVisible();
    await expect(row.queryByRole("textbox")).toBeNull();
  },
});

/** Right after landing: Claude writes, and nothing waits for it. */
export const BeingWritten = meta.story({
  ...at(
    landed({
      result: { state: "writing" },
      landing: { ...landed().landing!, route: "local", prUrl: null, at: Date.now() },
    }),
  ),
  play: async ({ canvas, userEvent }) => {
    const row = await opened(canvas, userEvent);
    await expect(foldOf(row)).toHaveAccessibleName("Landed today, abc1234");
    await expect(row.getByRole("status")).toHaveTextContent("Claude is writing what it changed.");
    await expect(row.queryByRole("textbox")).toBeNull();
  },
});

/** Claude is done while the line is open: its words come in where it said that it writes. */
export const Arrives = meta.story({
  ...at(landed({ result: { state: "writing" } })),
  play: async ({ canvas, userEvent, loaded }) => {
    const row = await opened(canvas, userEvent);
    await expect(row.getByRole("status")).toBeVisible();
    const written = landed({ result: { state: "written", text: words } });
    (loaded["queryClient"] as QueryClient).setQueryData<Workspace[]>(
      workspacesQuery.queryKey,
      (all) => all!.map((each) => (each.id === written.id ? written : each)),
    );
    await expect(await fieldOf(row)).toHaveValue(words);
  },
});

export const There = meta.story({
  ...at(landed({ result: { state: "written", text: words } })),
  play: async ({ canvas, userEvent }) => {
    const row = await opened(canvas, userEvent);
    await expect(foldOf(row)).toHaveAttribute("aria-expanded", "true");
    await expect(await fieldOf(row)).toHaveValue(words);
  },
});

/** Typed over where it stands: Enter saves it, and the Page's text has nothing of it. */
export const Edited = meta.story({
  ...at(landed({ result: { state: "written", text: words } })),
  play: async ({ canvas, userEvent }) => {
    const row = await opened(canvas, userEvent);
    const field = await fieldOf(row);
    await userEvent.clear(field);
    await userEvent.type(field, "Pictures load late. Looks fine on my old phone.{Enter}");
    await waitFor(() =>
      expect(save.mock.lastCall?.[0]).toEqual({
        workspaceId: ids.landed,
        text: "Pictures load late. Looks fine on my old phone.",
      }),
    );
    await expect(save).toHaveBeenCalledTimes(1);
    await expect(field).not.toHaveFocus();
    await expect(field).toHaveValue("Pictures load late. Looks fine on my old phone.");
    await expect(await textOf(canvas)).not.toHaveTextContent("old phone");
  },
});

/** Esc brings back what stood there, and without words the commit's title does. */
export const TakenBack = meta.story({
  ...at(landed({ result: { state: "written", text: words } })),
  play: async ({ canvas, userEvent }) => {
    const row = await opened(canvas, userEvent);
    const field = await fieldOf(row);
    await userEvent.type(field, " And more");
    await userEvent.keyboard("{Escape}");
    await expect(field).toHaveValue(words);
    await userEvent.clear(field);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(field).toHaveValue("Load the landing page's pictures late"));
    await expect(save.mock.calls.map(([input]) => input)).toEqual([
      { workspaceId: ids.landed, text: "" },
    ]);
  },
});

/** Claude couldn't write it: the commit's title stands there, to be typed over as well. */
export const Failed = meta.story({
  ...at(landed()),
  play: async ({ canvas, userEvent }) => {
    const row = await opened(canvas, userEvent);
    await expect(await fieldOf(row)).toHaveValue("Load the landing page's pictures late");
    await expect(row.queryByRole("alert")).toBeNull();
  },
});

/** Loom couldn't save it: what was typed stays, and leaving the field again tries once more. */
export const NotSaved = meta.story({
  ...at(landed({ result: { state: "written", text: words } })),
  play: async ({ canvas, userEvent }) => {
    save.mockRejectedValueOnce(new Error("The disk is full."));
    const row = await opened(canvas, userEvent);
    const field = await fieldOf(row);
    await userEvent.clear(field);
    await userEvent.type(field, "Pictures load late.");
    await userEvent.tab();
    await expect(await row.findByRole("alert")).toHaveTextContent(
      "Couldn't save it: The disk is full.",
    );
    await expect(field).toHaveValue("Pictures load late.");
    await expect(field).toBeInvalid();
  },
});

/** One closed without landing, and one whose Worktree couldn't be made, each say so. */
export const NotLanded = meta.story({
  ...at(
    from(page, of(ids.closed), { title: "Try it without a framework", createdAt: 20 }),
    from(page, of(ids.failed), { title: "Measure it on a phone", createdAt: 10 }),
  ),
  play: async ({ canvas }) => {
    const closed = await lineOf(canvas);
    await expect(closed.getByText("Closed without landing")).toBeVisible();
    await expect(canvas.getByText("Couldn't be made")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: /^Landed/ })).toBeNull();
  },
});

/** On a phone the fold has a line of its own under the title. */
export const OnAPhone = meta.story({
  ...at(
    landed({ result: { state: "written", text: words }, createdAt: 30 }),
    from(page, of(ids.closed), { title: "Try it without a framework", createdAt: 20 }),
  ),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const row = await opened(canvas, userEvent);
    await expect(await fieldOf(row)).toHaveValue(words);
    const title = row.getByRole("link", { name: "Load the pictures late" });
    await expect(foldOf(row).getBoundingClientRect().top).toBeGreaterThanOrEqual(
      title.getBoundingClientRect().bottom - 1,
    );
  },
});
