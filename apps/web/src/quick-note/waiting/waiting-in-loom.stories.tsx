import { expect, screen, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../../.storybook/app-at.ts";
import { titleOf, type Loaded } from "../../../.storybook/page-story.ts";
import preview from "../../../.storybook/preview.tsx";
import { seedSidebar } from "../../../.storybook/sidebar-data.ts";
import { seedDailyNotes } from "../../daily-notes/daily-notes-samples.ts";
import { garden, seedTaskDatabases } from "../quick-note-samples.ts";
import {
  cellar,
  keepWaitingNotes,
  keys,
  meter,
  type SampleNotesServer,
} from "./waiting-samples.ts";

// Loom as it opens on the phone, or anywhere else quick notes waited: it sends them. The
// stories' day is Tuesday, 15 December 2026.

const loomOf = ({ loaded }: { loaded: Loaded }) => loaded.notes as SampleNotesServer;
const phone = { viewport: { value: "phone" } };

const meta = preview.meta({
  ...appAt("/"),
  parameters: { ...appAt("/").parameters, layout: "fullscreen" },
  beforeEach: [
    seeded(seedSidebar),
    seeded((queryClient) => seedDailyNotes(queryClient)),
    seeded((queryClient) => seedTaskDatabases(queryClient)),
  ],
});

/** One, with the way to it. */
export const SaysWhatItSent = meta.story({
  // The page it opens has its own chunk there too.
  loaders: appAt(`/pages/${cellar.note.id}`).loaders,
  beforeEach: () => keepWaitingNotes(cellar),
  play: async ({ canvas, userEvent }) => {
    const says = await screen.findByText("A quick note that waited on this device is saved");
    await waitFor(() => expect(says).toBeVisible());
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    await expect(await titleOf(canvas)).toHaveValue("Tuesday, 15 December 2026");
  },
});

export const SeveralSent = meta.story({
  beforeEach: () => keepWaitingNotes(cellar, meter),
  play: async (story) => {
    const says = await screen.findByText("2 quick notes that waited on this device are saved");
    await waitFor(() => expect(says).toBeVisible());
    await expect(loomOf(story).written.map(({ id }) => id)).toEqual([
      meter.note.id,
      cellar.note.id,
    ]);
    await expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
  },
});

/** One more, a while after those: it is said of that one alone. */
export const AnotherOneLater = meta.story({
  beforeEach: SeveralSent.input.beforeEach,
  play: async () => {
    await screen.findByText("2 quick notes that waited on this device are saved");
    await keepWaitingNotes(keys);
    window.dispatchEvent(new Event("online"));
    const says = await screen.findByText("A quick note that waited on this device is saved");
    await waitFor(() => expect(says).toBeVisible());
  },
});

/** Its Database is gone: Loom asks without taking the page from under the person. */
export const OneNeedsAPlace = meta.story({
  beforeEach: [
    () => keepWaitingNotes(keys),
    (story) => {
      loomOf(story).answers = ({ task }) =>
        task?.databaseId === keys.note.task!.databaseId
          ? { outcome: "asks", asks: "database" }
          : null;
    },
  ],
  play: async ({ userEvent }) => {
    const says = await screen.findByText("A quick note from this device needs a place");
    await waitFor(() => expect(says).toBeVisible());
    await userEvent.click(screen.getByRole("button", { name: "Pick one" }));
    const dialog = await screen.findByRole("dialog", { name: "Quick note" });
    await expect(
      within(dialog).getByRole("region", { name: "Where does “Hand over the keys” go?" }),
    ).toBeVisible();
  },
});
export const OneNeedsAPlaceOnAPhone = meta.story({
  ...OneNeedsAPlace.input,
  globals: phone,
});

export const PuttingItOffAndPickingIt = meta.story({
  ...OneNeedsAPlace.input,
  play: async (story) => {
    await OneNeedsAPlace.input.play!(story);
    const { userEvent } = story;
    await userEvent.click(screen.getByRole("button", { name: "Later" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Put off again while the toast is still leaving: it asks all the same.
    (await screen.findByRole("button", { name: "Pick one" })).click();
    (await screen.findByRole("button", { name: "Later" })).click();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(await screen.findByRole("button", { name: "Pick one" }));
    await userEvent.click(await screen.findByRole("button", { name: /Jobs before winter/ }));
    await expect(
      await screen.findByText("A quick note that waited on this device is saved"),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await expect(loomOf(story).written.at(-1)!.task).toEqual({ databaseId: garden.id, due: null });
  },
});
