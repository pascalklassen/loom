import type { DatabaseSetup } from "@loom/contract";
import { expect, screen, waitFor, within, type userEvent as user } from "storybook/test";
import { gardenJobs, known, phone } from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { jobs, picked, tenRows } from "./database-samples.ts";

// "Quick note" in a Database's "…": which Properties the Quick note box asks for when it
// makes a row there. The box itself is in ../quick-note.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const properties = [picked.state, picked.size, jobs.due, jobs.hours, jobs.done, picked.needs];
const views = [{ name: "Jobs" }];

const opened = async (canvas: Canvas, userEvent: Pick<typeof user, "click">) => {
  await userEvent.click(await canvas.findByRole("button", { name: /^More for the View/ }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "Quick note" }));
  return within(await screen.findByRole("dialog", { name: "Quick note" }));
};
const listed = (panel: Awaited<ReturnType<typeof opened>>, name: string) =>
  within(panel.getByRole("list", { name }))
    .getAllByRole("listitem")
    .map((line) => line.textContent);
const namesAskedFor = (loaded: Loaded) => {
  const setup: DatabaseSetup = known(loaded).setup;
  return setup.quickEntry?.map((id) => setup.properties.find((each) => each.id === id)!.name);
};

/** Nobody picked yet: the first three of the first View that the box can fill in. */
export const TheFirstThree = meta.story({
  ...gardenJobs({ rows: tenRows, properties, views }),
  play: async ({ canvas, userEvent }) => {
    const panel = await opened(canvas, userEvent);
    await expect(listed(panel, "Asks for")).toEqual(["State", "Size", "Due"]);
    // The Tags aren't among them: they take more than a second to fill in.
    await expect(listed(panel, "Doesn't ask for")).toEqual(["Hours", "Done"]);
  },
});

export const PickingThem = meta.story({
  ...gardenJobs({ rows: tenRows, properties, views }),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await opened(canvas, userEvent);
    await userEvent.click(panel.getByRole("switch", { name: "Ask for Hours" }));
    await waitFor(() =>
      expect(listed(panel, "Asks for")).toEqual(["State", "Size", "Due", "Hours"]),
    );
    await expect(panel.getByRole("switch", { name: "Ask for Hours" })).toHaveFocus();
    await userEvent.click(panel.getByRole("switch", { name: "Ask for State" }));
    await userEvent.click(panel.getByRole("button", { name: "Move Hours up" }));
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    await waitFor(() => expect(listed(panel, "Asks for")).toEqual(["Hours", "Size", "Due"]));
    // The arrow up has nowhere on to go now, so the one beside it has the focus.
    await expect(panel.getByRole("button", { name: "Move Hours down" })).toHaveFocus();
    await expect(namesAskedFor(loaded)).toEqual(["Hours", "Size", "Due"]);
  },
});

/** With none picked it asks for the title alone. */
export const OnlyTheTitle = meta.story({
  ...gardenJobs({ rows: tenRows, properties, views, quickEntry: [] }),
  play: async ({ canvas, userEvent }) => {
    const panel = await opened(canvas, userEvent);
    await expect(panel.queryByRole("list", { name: "Asks for" })).toBeNull();
    await expect(listed(panel, "Doesn't ask for")).toHaveLength(5);
  },
});

/** A Database with nothing that the box can fill in. */
export const NothingToAskFor = meta.story({
  ...gardenJobs({ rows: tenRows, properties: [picked.needs], views }),
  play: async ({ canvas, userEvent }) => {
    const panel = await opened(canvas, userEvent);
    await expect(panel.getByText(/there is no Text, Number/)).toBeVisible();
  },
});

export const OnAPhone = meta.story({ ...TheFirstThree.input, globals: phone });
