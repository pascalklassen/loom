import type { Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import { body, gardenJobs, phone, value } from "../../.storybook/database-story.ts";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { ids } from "../../.storybook/sidebar-data.ts";
import { from, of, withStarted } from "../../.storybook/started-from.ts";
import { eachPicked, optionIn, picked, plans, tenTasks } from "../databases/database-samples.ts";
import { seedHistory, type SampleVersion } from "../pages/history-samples.ts";
import { docOf, line, SamplePageServer, type SamplePageServers } from "../pages/page-samples.ts";

// A Task and the Workspace started from it: Loom moves its status as the Workspace starts,
// lands, closes or fails, the line under its Properties says which it was, and its history
// what Loom did.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const task = tenTasks[1]!.page;
const text = docOf(line("Two boards by the gate are rotten. The posts still hold."));

/** At the Task with this status, and the Workspace started from it. */
const at = (state: string, workspace: Workspace, more: ReturnType<typeof seeded>[] = []) => {
  const rows = tenTasks.map((row) =>
    row.page.id === task.id
      ? {
          ...row,
          values: { ...row.values, [picked.state.id]: optionIn(picked.state, state).id },
        }
      : row,
  );
  const story = gardenJobs({
    rows,
    properties: eachPicked,
    at: task,
    others: Object.values(plans),
  });
  return {
    ...story,
    beforeEach: [
      ({ loaded }: { loaded: Loaded }) => {
        const servers = loaded.pageServers as SamplePageServers;
        servers.put(task.id, new SamplePageServer(task.title, text));
      },
      story.beforeEach,
      withStarted(workspace),
      ...more,
    ],
  };
};
const started = (id: string, more: Partial<Workspace> = {}) =>
  from(task, of(id), { title: task.title, ...more });

/** What the Task's status and its Workspace's line say. */
async function says(canvas: Canvas, state: string, ...words: string[]) {
  await expect(await value(canvas, "State of Mend the fence")).toHaveTextContent(state);
  const list = await canvas.findByRole("list", { name: "Workspaces from this Page" });
  const lines = within(list).getAllByRole("listitem");
  await expect(lines).toHaveLength(1);
  for (const each of words) await expect(lines[0]).toHaveTextContent(each);
}

/** Started: the first status under In progress, and the line of the Workspace at work. */
export const Started = meta.story({
  ...at("Under way", started(ids.working)),
  play: ({ canvas }) => says(canvas, "Under way", "Working"),
});

/** Its setup failed: that can be tried again, so the Task stays in progress. */
export const SetupFailed = meta.story({
  ...at("Under way", started(ids.setupFailed)),
  play: ({ canvas }) => says(canvas, "Under way", "Setup failed"),
});

export const Landed = meta.story({
  ...at("Done", started(ids.landed)),
  play: ({ canvas }) => says(canvas, "Done", "Landed"),
});

/** Closed without landing: the Task has the status from before again. */
export const Closed = meta.story({
  ...at("Waiting for parts", started(ids.closed)),
  play: ({ canvas }) => says(canvas, "Waiting for parts", "Closed without landing"),
});

export const CouldNotBeMade = meta.story({
  ...at("Not started", started(ids.failed)),
  play: ({ canvas }) => says(canvas, "Not started", "Couldn't be made"),
});

export const LandedOnAPhone = meta.story({
  ...Landed.input,
  globals: phone,
});

const loom = (what: string, workspaceId: string, hour: number, minute: number): SampleVersion => ({
  at: new Date(2026, 11, 15, hour, minute),
  by: { kind: "loom" },
  reason: { type: "did", what, workspaceId },
  content: { title: task.title, doc: text },
});
const closed = started(ids.closed, {
  title: "Mend it with old boards",
  createdAt: 0,
  updatedAt: new Date(2026, 11, 15, 8, 45).getTime(),
});
const landedAt = new Date(2026, 11, 15, 11, 30).getTime();
const landed = started(ids.landed, {
  landing: { ...of(ids.landed).landing!, at: landedAt },
  updatedAt: landedAt,
});
const history: SampleVersion[] = [
  { at: new Date(2026, 11, 14, 17, 20), content: { title: task.title, doc: text } },
  loom("Moved to Under way", closed.id, 8, 10),
  loom("Moved back to Waiting for parts", closed.id, 8, 45),
  loom("Moved to Under way", landed.id, 9, 5),
  loom("Moved to Done", landed.id, 11, 30),
];
const withHistory = at("Done", landed, [
  withStarted(closed, landed),
  ({ loaded }) => {
    const server = (loaded.pageServers as SamplePageServers).of(task.id);
    seedHistory(loaded.queryClient as QueryClient, task, server, history);
  },
]);

async function openHistory(
  canvas: Canvas,
  userEvent: { click: (element: Element) => Promise<void> },
): Promise<Canvas> {
  await canvas.findByRole("textbox", { name: "Text" });
  const [bar] = canvas.getAllByRole("banner");
  await userEvent.click(await within(bar!).findByRole("button", { name: /^More for/ }));
  await userEvent.click(await body().findByRole("menuitem", { name: "History" }));
  return within(await canvas.findByRole("complementary", { name: "History" }));
}

/** Its history says what Loom did, each time with the Workspace, a link to it. */
export const History = meta.story({
  ...withHistory,
  play: async ({ canvas, userEvent }) => {
    const list = await openHistory(canvas, userEvent);
    const words = list
      .getAllByRole("listitem")
      .map((row: HTMLElement) => row.innerText.replaceAll(/\s+/g, " "));
    await expect(words).toEqual([
      "11:30 AM Loom, as it is now Moved to Done Mend the fence",
      "9:05 AM Loom Moved to Under way Mend the fence",
      "8:45 AM Loom Moved back to Waiting for parts Mend it with old boards",
      "8:10 AM Loom Moved to Under way Mend it with old boards",
      "5:20 PM You",
    ]);
    await expect(list.getAllByRole("link", { name: "Mend the fence" })[0]).toHaveAttribute(
      "href",
      `/projects/loom/workspaces/${landed.id}`,
    );
  },
});

/** A Workspace that is gone for good, with its Project: what Loom did still stands. */
export const HistoryWithoutItsWorkspace = meta.story({
  ...at("Done", landed, [
    ({ loaded }) => {
      const server = (loaded.pageServers as SamplePageServers).of(task.id);
      seedHistory(loaded.queryClient as QueryClient, task, server, [
        ...history.slice(0, 1),
        loom("Moved to Done", "1a000000-0000-4000-8000-0000000000ff", 11, 30),
      ]);
    },
  ]),
  play: async ({ canvas, userEvent }) => {
    const list = await openHistory(canvas, userEvent);
    await expect(list.getByText("Moved to Done")).toBeVisible();
    await expect(list.queryByRole("link")).toBeNull();
  },
});

export const HistoryOnAPhone = meta.story({
  ...withHistory,
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const list = await openHistory(canvas, userEvent);
    const [workspace] = list.getAllByRole("link", { name: "Mend the fence" });
    await waitFor(() =>
      expect(workspace!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44),
    );
  },
});
