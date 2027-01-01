import type { Option, Property } from "@loom/contract";
import { optionsOf } from "@loom/databases";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fireEvent, fn, waitFor, within, type userEvent as user } from "storybook/test";
import {
  body,
  editColumn,
  gardenJobs,
  known,
  nameIn,
  phone,
  table,
  value,
  valueOf,
  dragging,
  hasMadeRoom,
} from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import { titleOf, type Canvas, type Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { orpc } from "../rpc/client.ts";
import { useSidebar } from "../shell/sidebar-store.ts";
import { change, withProperty, withRow } from "./database-query.ts";
import {
  databasePage,
  eachPicked,
  optionIn,
  people,
  peopleRows,
  picked,
  plans,
  tenRows,
  tenTasks,
  withColours,
} from "./database-samples.ts";

// Choices, Tags, a Status, links to Pages and web addresses in a Database: how they
// show, how each is filled in, and how the values they can have are set up.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const [, fence, potatoes] = tenTasks as [unknown, ...typeof tenTasks];
/** The jobs as Tasks, with the Pages and the other Database their links can lead to. */
const gardenTasks = (more: Parameters<typeof gardenJobs>[0] = {}) =>
  gardenJobs({
    rows: tenTasks,
    properties: eachPicked,
    others: [...Object.values(plans), people, ...peopleRows],
    ...more,
  });

type UserEvent = Pick<typeof user, "click">;

const setupOf = (loaded: Loaded, { id }: Property) =>
  known(loaded).setup.properties.find((each) => each.id === id)!;
const optionNames = (loaded: Loaded, property: Property) =>
  optionsOf(setupOf(loaded, property)).map(({ name }) => name);
/** Opens the panel of a value, and finds what is in it. */
async function filling(canvas: Canvas, userEvent: UserEvent, label: string) {
  await userEvent.click(await value(canvas, label));
  const panel = await body().findByRole("dialog", { name: label });
  await waitFor(() => expect(panel).toBeVisible());
  return within(panel);
}
const lines = (panel: Canvas) =>
  panel.getAllByRole("option").map((each: HTMLElement) => each.textContent);

/** The same, with the colours that the person gave the values of the Choice and the Tags. */
const coloured = [
  picked.state,
  withColours(picked.size, ["green", "yellow", "red"]),
  withColours(picked.needs, ["orange", "blue", "purple", "teal", "pink"]),
];

/** Colours of the values, in a table with a colour for some of its rows too: a faint one has none. */
export const ColoredValues = meta.story({
  ...gardenTasks({
    properties: coloured,
    views: [
      {
        name: "Table",
        colours: [
          {
            property: picked.state.id,
            test: "is",
            value: optionIn(picked.state, "Done").id,
            colour: "faint",
          },
          {
            property: picked.state.id,
            test: "is",
            value: optionIn(picked.state, "Under way").id,
            colour: "amber",
          },
        ],
      },
      { name: "Board", layout: "board", by: picked.size.id },
    ],
  }),
  play: async ({ canvas }) => {
    const fillIn = async (label: string, name: string) =>
      getComputedStyle(within(await value(canvas, label)).getByText(name).parentElement!)
        .backgroundColor;
    const weekend = await fillIn("Size of Mend the fence", "A weekend");
    const half = await fillIn(
      "Size of Clean out the greenhouse, and wash the panes inside and out",
      "Half a day",
    );
    await expect(weekend).not.toBe(half);
    await expect(await fillIn("Size of Prune the apple trees", "Half a day")).not.toBe(half);
  },
});

/** Its columns go by a Choice, and have its colours. */
export const ColoredColumns = meta.story({
  ...gardenTasks({
    properties: coloured,
    views: [{ name: "Board", layout: "board", by: picked.size.id }],
  }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("region", { name: "A weekend" })).toBeVisible();
  },
});

/** Choices and Tags are plain; of a Status what is in progress and what is done stand out. */
export const EachTypeInATable = meta.story({
  // Without the widest rows and the sidebar, so that all five are in sight.
  ...gardenTasks({ rows: tenTasks.slice(2) }),
  play: async ({ canvas }) => {
    useSidebar.setState({ hidden: true });
    await table(canvas);
    await expect(await value(canvas, "Size of Lay the new path")).toHaveTextContent("A weekend");
    await expect(await value(canvas, "Needs of Lay the new path")).toHaveTextContent("Two people");
    await expect(await value(canvas, "State of Sow broad beans")).toHaveTextContent("Not started");
    await expect(await value(canvas, "Plans of Lay the new path")).toHaveTextContent(
      "Letter to the neighbours",
    );
    await expect(canvas.getByRole("link", { name: "seeds.example" })).toBeVisible();
  },
});

/** Tags stand in their Property's order, whichever was picked first. */
export const EachTypeOnARowsPage = meta.story({
  ...gardenTasks({ at: fence!.page }),
  play: async ({ canvas }) => {
    await expect(await value(canvas, "State of Mend the fence")).toHaveTextContent("Under way");
    await expect(await value(canvas, "Needs of Mend the fence")).toHaveAccessibleName(
      "Needs of Mend the fence: Dry weather, Two people, Van",
    );
    await expect(await value(canvas, "Plans of Mend the fence")).toHaveAccessibleName(
      "Plans of Mend the fence: What the garden may cost, Plan of the beds",
    );
    await expect(canvas.getByRole("link", { name: "timber.example/boards/oak" })).toHaveAttribute(
      "href",
      "https://www.timber.example/boards/oak",
    );
  },
});

// ---------------------------------------------------------------- filling them in

/** A Choice: its values, the one it has marked, and the ways to have none or to change them. */
export const FillingInAChoice = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent }) => {
    const panel = await filling(canvas, userEvent, "Size of Mend the fence");
    await waitFor(() => expect(panel.getByRole("combobox")).toHaveFocus());
    await expect(lines(panel)).toEqual([
      "Small",
      "Half a day",
      "A weekend (picked)",
      "No Size",
      "Edit values",
    ]);
  },
});

/** The mark is on the value the row has now, so Enter alone keeps what someone else picked. */
export const PickedMeanwhile = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await filling(canvas, userEvent, "Size of Mend the fence");
    await waitFor(() => expect(panel.getByRole("combobox")).toHaveFocus());
    const small = optionIn(picked.size, "Small").id;
    change(loaded.queryClient as QueryClient, databasePage.id, (now) =>
      withRow(now, fence!.page.id, { [picked.size.id]: small }),
    );
    await panel.findByRole("option", { name: "Small (picked)" });
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(body().queryByRole("dialog")).not.toBeInTheDocument());
    await expect(await value(canvas, "Size of Mend the fence")).toHaveTextContent("Small");
    await expect(valueOf(loaded, fence!, picked.size)).toBe(small);
  },
});

/** The list narrows while the person types, Enter takes, and Tab goes on to the next value. */
export const ChoicePicked = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await filling(canvas, userEvent, "Size of Mend the fence");
    await userEvent.keyboard("half");
    await expect(lines(panel)).toEqual(["Half a day", "Make “half”"]);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(body().queryByRole("dialog")).not.toBeInTheDocument());
    await expect(await value(canvas, "Size of Mend the fence")).toHaveFocus();
    const half = optionIn(picked.size, "Half a day").id;
    await waitFor(() => expect(valueOf(loaded, fence!, picked.size)).toBe(half));
    await userEvent.keyboard("{Enter}");
    await userEvent.click(await body().findByRole("option", { name: "No Size" }));
    await waitFor(() => expect(valueOf(loaded, fence!, picked.size)).toBeUndefined());
    await userEvent.keyboard("{Enter}");
    await body().findByRole("dialog", { name: "Size of Mend the fence" });
    await userEvent.keyboard("{Tab}");
    await expect(await value(canvas, "Needs of Mend the fence")).toHaveFocus();
  },
});

/** What isn't there yet is made while filling in a row, and other rows can have it from then on. */
export const NewValueWhileFillingIn = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await filling(canvas, userEvent, "Size of Sow broad beans");
    await userEvent.keyboard("An hour");
    await expect(lines(panel)).toEqual(["Make “An hour”"]);
    await userEvent.keyboard("{Enter}");
    await waitFor(async () =>
      expect(await value(canvas, "Size of Sow broad beans")).toHaveTextContent("An hour"),
    );
    await expect(optionNames(loaded, picked.size)).toEqual([
      "Small",
      "Half a day",
      "A weekend",
      "An hour",
    ]);
  },
});

/** A rule gives the row a later day with the new value, so a row that waits for it moved on. */
export const NewValueAndMovedAlong = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent, loaded }) => {
    const option = { id: crypto.randomUUID(), position: 9, name: "An hour", deleted: false };
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.database.addOption.mutationKey(), {
      mutationFn: () => Promise.resolve({ changes: [8, 9], option, along: [potatoes!.page.id] }),
    });
    await filling(canvas, userEvent, "Size of Sow broad beans");
    await userEvent.keyboard("An hour{Enter}");
    const line = await body().findByText("1 row that waits for it moved along.");
    await waitFor(() => expect(line).toBeVisible());
    await expect(await value(canvas, "Size of Sow broad beans")).toHaveTextContent("An hour");
  },
});

/** Tags: the same list, which stays open for more. Backspace takes the last one out. */
export const FillingInTags = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await filling(canvas, userEvent, "Needs of Order seed potatoes");
    await waitFor(() => expect(panel.getByRole("combobox")).toHaveFocus());
    await userEvent.keyboard("van{Enter}");
    await userEvent.keyboard("ladder{Enter}");
    await userEvent.keyboard("Twine{Enter}");
    await waitFor(() => expect(valueOf(loaded, potatoes!, picked.needs)).toHaveLength(3));
    await expect(lines(panel)).toContain("Twine (picked)");
    // Held to empty the field, Backspace takes none of them.
    await fireEvent.keyDown(panel.getByRole("combobox"), { key: "Backspace", repeat: true });
    await expect(valueOf(loaded, potatoes!, picked.needs)).toHaveLength(3);
    await userEvent.keyboard("{Backspace}");
    await waitFor(() =>
      expect(valueOf(loaded, potatoes!, picked.needs)).toEqual(
        ["Van", "Ladder"].map((name) => optionIn(picked.needs, name).id),
      ),
    );
    await expect(lines(panel)).toEqual([
      "Ladder (picked)",
      "Dry weather",
      "Two people",
      "Van (picked)",
      "Gloves",
      "Twine",
      "Edit values",
    ]);
  },
});

/** A new Tag and what is picked before it is there both stay, whichever is answered first. */
export const TagPickedWhileOneIsMade = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent, loaded }) => {
    const queryClient = loaded.queryClient as QueryClient;
    const answer = Promise.withResolvers<{ changes: number[]; option: Option }>();
    queryClient.setMutationDefaults(orpc.database.addOption.mutationKey(), {
      mutationFn: () => answer.promise,
    });
    const kept = fn();
    queryClient.setMutationDefaults(orpc.database.setValues.mutationKey(), {
      // Nothing of it is answered before the Tag is.
      mutationFn: (asked: { rows: unknown[] }) => {
        kept(asked.rows);
        return answer.promise.then(() => ({ changes: [9] }));
      },
    });
    const panel = await filling(canvas, userEvent, "Needs of Order seed potatoes");
    await waitFor(() => expect(panel.getByRole("combobox")).toHaveFocus());
    await userEvent.keyboard("Twine{Enter}");
    await userEvent.keyboard("van{Enter}");
    const twine = { id: crypto.randomUUID(), position: 9, name: "Twine", deleted: false };
    answer.resolve({ changes: [8], option: twine });
    const both = [optionIn(picked.needs, "Van").id, twine.id];
    await waitFor(() =>
      expect(kept).toHaveBeenLastCalledWith([
        { page: potatoes!.page.id, values: { [picked.needs.id]: both } },
      ]),
    );
    await expect(await panel.findByRole("option", { name: "Twine (picked)" })).toBeVisible();
    await expect(lines(panel)).toContain("Van (picked)");
  },
});

/** A Status: always one of them, and none is made here, since it needs a part. */
export const FillingInAStatus = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent }) => {
    const panel = await filling(canvas, userEvent, "State of Mend the fence");
    await expect(lines(panel)).toEqual([
      "Not started",
      "Waiting for parts",
      "Under way (picked)",
      "Done",
      "Given up",
      "Edit statuses",
    ]);
  },
});

export const NoSuchStatus = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent }) => {
    const panel = await filling(canvas, userEvent, "State of Mend the fence");
    await userEvent.keyboard("Later");
    await expect(lines(panel)).toEqual(["There is no such status.", "Edit statuses"]);
  },
});

/** Links to Pages: those linked now on top, each the way to its Page; "New Page" last. */
export const FillingInPages = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent }) => {
    const panel = await filling(canvas, userEvent, "Plans of Mend the fence");
    const linked = within(panel.getByRole("list", { name: "Linked now" }));
    await expect(linked.getAllByRole("link").map((each) => each.textContent)).toEqual([
      "What the garden may cost",
      "🌱Plan of the beds",
    ]);
    await expect(lines(panel).at(-1)).toBe("New Page");
    await userEvent.keyboard("letter");
    await expect(lines(panel)).toEqual(["Letter to the neighboursloom-docs", "New Page “letter”"]);
  },
});

/** By keyboard, Shift+Tab goes up to those linked now, and Tab goes on from the field. */
export const LinkedPagesByKeyboard = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await filling(canvas, userEvent, "Plans of Mend the fence");
    const field = panel.getByRole("combobox");
    await waitFor(() => expect(field).toHaveFocus());
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    await expect(panel.getByRole("button", { name: "Take out Plan of the beds" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(valueOf(loaded, fence!, picked.plans)).toEqual([plans.budget.id]));
    await expect(field).toHaveFocus();
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    await expect(
      panel.getByRole("button", { name: "Take out What the garden may cost" }),
    ).toHaveFocus();
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    await expect(panel.getByRole("link", { name: "What the garden may cost" })).toHaveFocus();
  },
});

/** A pick links it, "×" takes one out, and a new Page is linked as it is made. */
export const PagesLinked = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await filling(canvas, userEvent, "Plans of Mend the fence");
    await userEvent.keyboard("letter{Enter}");
    await userEvent.click(
      await panel.findByRole("button", { name: "Take out What the garden may cost" }),
    );
    await waitFor(() =>
      expect(valueOf(loaded, fence!, picked.plans)).toEqual([plans.beds.id, plans.neighbours.id]),
    );
    await userEvent.type(panel.getByRole("combobox"), "Wood to buy{Enter}");
    await expect(await panel.findByRole("link", { name: "Wood to buy" })).toBeVisible();
    await userEvent.click(panel.getByRole("link", { name: "Plan of the beds" }));
    await waitFor(async () => expect(await titleOf(canvas)).toHaveValue("Plan of the beds"));
  },
});

/** Limited to one Database, its rows alone are found, and a new Page is one more of them. */
export const FillingInALimitedOne = meta.story({
  ...gardenTasks({
    properties: [{ ...picked.plans, name: "Helper", linksTo: people.id, single: true }],
    rows: tenRows.slice(0, 3),
  }),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await filling(canvas, userEvent, "Helper of Mend the fence");
    await expect(panel.getByRole("combobox")).toHaveAttribute(
      "placeholder",
      "Find a Page in People",
    );
    await expect(lines(panel).toSorted()).toEqual(["Kim", "New Page", "Robin"]);
    await userEvent.keyboard("kim");
    await userEvent.keyboard("{Enter}");
    // One is all it holds, so that is done.
    await waitFor(() => expect(body().queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(valueOf(loaded, fence!, picked.plans)).toEqual([peopleRows[0]!.id]));
    await filling(canvas, userEvent, "Helper of Mend the fence");
  },
});

/** A Web address opens on a click; the pencil beside it changes it. */
export const ChangingAWebAddress = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent, loaded }) => {
    const link = await canvas.findByRole("link", { name: "seeds.example" });
    await expect(link).toHaveAttribute("target", "_blank");
    await userEvent.click(
      canvas.getByRole("button", { name: "Change Shop of Order seed potatoes" }),
    );
    const field = await canvas.findByRole("textbox", { name: "Shop of Order seed potatoes" });
    await waitFor(() => expect(field).toHaveFocus());
    await expect(field).toHaveValue("https://seeds.example");
    await userEvent.keyboard("{Control>}a{/Control}beans.example/broad{Enter}");
    await expect(await canvas.findByRole("link", { name: "beans.example/broad" })).toBeVisible();
    await waitFor(() =>
      expect(valueOf(loaded, potatoes!, picked.shop)).toBe("https://beans.example/broad"),
    );
    await userEvent.keyboard("{Enter}");
    await canvas.findByRole("textbox", { name: "Shop of Order seed potatoes" });
  },
});

export const NotAWebAddress = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await value(canvas, "Shop of Prune the apple trees"));
    await userEvent.keyboard("the shop in town{Enter}");
    const why = await body().findByText("This isn't a web address.");
    await waitFor(() => expect(why).toBeVisible());
  },
});

// ---------------------------------------------------------------- setting them up

/** The values of a Choice, in the order they are offered in. */
export const PanelOfAChoice = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Size");
    await userEvent.click(panel.getByRole("textbox", { name: "New value" }));
    await userEvent.keyboard("A week{Enter}");
    await expect(await panel.findByRole("textbox", { name: "Name of A week" })).toBeVisible();
    // The caret stays for the next one.
    await expect(panel.getByRole("textbox", { name: "New value" })).toHaveFocus();
    await userEvent.click(panel.getByRole("textbox", { name: "Name of Small" }));
    await userEvent.keyboard("{Control>}a{/Control}An hour{Enter}");
    await waitFor(() =>
      expect(optionNames(loaded, picked.size)).toEqual([
        "An hour",
        "Half a day",
        "A weekend",
        "A week",
      ]),
    );
  },
});

const coloursOf = (loaded: Loaded, property: Property) =>
  optionsOf(setupOf(loaded, property)).map(({ colour }) => colour);

/** Each value has a colour beside its name, grey until one is picked. */
export const AValueGetsAColor = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Size");
    await userEvent.click(panel.getByRole("button", { name: "Color of Small: No color" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Green" }));
    await expect(await panel.findByRole("button", { name: "Color of Small: Green" })).toBeVisible();
    await expect(coloursOf(loaded, picked.size)).toEqual(["green", undefined, undefined]);
  },
});

/** Another, and none again. */
export const AColorTakenOff = meta.story({
  ...gardenTasks({ properties: coloured }),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Size");
    await userEvent.click(panel.getByRole("button", { name: "Color of Small: Green" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "No color" }));
    await expect(
      await panel.findByRole("button", { name: "Color of Small: No color" }),
    ).toBeVisible();
    await expect(coloursOf(loaded, picked.size)[0]).toBeUndefined();
  },
});

/** Typed back to what the field showed it is no new name, though someone gave it one meanwhile. */
export const TypedBackMeanwhile = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Size");
    const field = panel.getByRole("textbox", { name: "Name of Small" });
    await userEvent.click(field);
    await userEvent.keyboard("{Backspace}");
    change(loaded.queryClient as QueryClient, databasePage.id, (now) =>
      withProperty(now, picked.size.id, (each) => ({
        ...each,
        options: optionsOf(each).map((option) =>
          option.name === "Small" ? { ...option, name: "An hour" } : option,
        ),
      })),
    );
    await panel.findByRole("textbox", { name: "Name of An hour" });
    await userEvent.keyboard("l{Enter}");
    await expect(panel.getByRole("textbox", { name: "Name of An hour" })).toHaveValue("An hour");
    await expect(optionNames(loaded, picked.size)[0]).toBe("An hour");
  },
});

/** A Status has a list for each part, which says what its statuses count as. */
export const PanelOfAStatus = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent }) => {
    const panel = await editColumn(canvas, userEvent, "State");
    const inPart = (name: string) =>
      within(panel.getByRole("list", { name }))
        .getAllByRole("textbox")
        .map((each) => (each as HTMLInputElement).value);
    await expect(inPart("To do")).toEqual(["Not started", "Waiting for parts", ""]);
    await expect(inPart("In progress")).toEqual(["Under way", ""]);
    await expect(inPart("Done")).toEqual(["Done", "Given up", ""]);
  },
});

/** Alt+↓ and "…" put them in another order, and "…" moves a status to another part. */
export const PutInOrder = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "State");
    await userEvent.click(panel.getByRole("textbox", { name: "Name of Not started" }));
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await waitFor(() =>
      expect(optionNames(loaded, picked.state).slice(0, 2)).toEqual([
        "Waiting for parts",
        "Not started",
      ]),
    );
    await expect(panel.getByRole("textbox", { name: "Name of Not started" })).toHaveFocus();
    // The last one stays, and the caret where it is put next.
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    const fresh = panel.getByRole("textbox", { name: "New status under Done" });
    await userEvent.type(fresh, "Called off{Enter}");
    await expect(await panel.findByRole("textbox", { name: "Name of Called off" })).toBeVisible();
    await expect(fresh).toHaveFocus();
    await userEvent.click(panel.getByRole("button", { name: "More for Given up" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Move to In progress" }));
    const doing = within(panel.getByRole("list", { name: "In progress" }));
    await expect(await doing.findByRole("textbox", { name: "Name of Given up" })).toBeVisible();
    await waitFor(() =>
      expect(doing.getByRole("button", { name: "More for Given up" })).toHaveFocus(),
    );
  },
});

/** Drags "Waiting for parts" over "Under way", which is in another part, and holds it there. */
async function dragOver(canvas: Canvas, userEvent: UserEvent) {
  const panel = await editColumn(canvas, userEvent, "State");
  const itemOf = (name: string) => panel.getByRole("textbox", { name }).closest("li")!;
  const grip = itemOf("Name of Waiting for parts").querySelector("[data-drag-source]")!;
  const onto = itemOf("Name of Under way");
  const drag = dragging(grip, onto, { x: 20 });
  await drag.over();
  // Its own list closes up, so what stands over the other one goes up as well.
  await hasMadeRoom(panel.getByRole("heading", { name: "In progress" }));
  return drag;
}

const atRest = gardenTasks();
/** The lists make room for a dragged one where it would go. */
export const DraggedOverAnotherPart = meta.story({
  ...atRest,
  parameters: {
    ...atRest.parameters,
    // What is dragged is faded for as long as it is held.
    a11y: { config: { rules: [{ id: "color-contrast", enabled: false }] } },
  },
  play: async ({ canvas, userEvent }) => {
    await dragOver(canvas, userEvent);
  },
});

/** Dropped in another part, a status counts as that from then on. */
export const DraggedToAnotherPart = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent, loaded }) => {
    const { drop } = await dragOver(canvas, userEvent);
    drop();
    await waitFor(() =>
      expect(optionNames(loaded, picked.state)).toEqual([
        "Not started",
        "Waiting for parts",
        "Under way",
        "Done",
        "Given up",
      ]),
    );
    const moved = optionIn(setupOf(loaded, picked.state), "Waiting for parts");
    await expect(moved.part).toBe("doing");
  },
});

/** No two values share a name, whichever case it is written in. */
export const NameUsedTwice = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "State");
    const field = panel.getByRole("textbox", { name: "Name of Waiting for parts" });
    await userEvent.clear(field);
    await userEvent.type(field, "given up");
    const why = "There is already a status called “Given up”.";
    await expect(await panel.findByText(why)).toBeVisible();
    await expect(field).toHaveAccessibleDescription(why);
    // Left like that, it is called what it was.
    await userEvent.click(panel.getByRole("textbox", { name: "New status under Done" }));
    await expect(field).toHaveValue("Waiting for parts");
    await userEvent.keyboard("Under way{Enter}");
    await expect(
      await panel.findByText("There is already a status called “Under way”."),
    ).toBeVisible();
    await expect(optionNames(loaded, picked.state)).toHaveLength(5);
  },
});

/** The last status of a part can't leave it; the menu says why. */
export const LastOfItsPart = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent }) => {
    const panel = await editColumn(canvas, userEvent, "State");
    await userEvent.click(panel.getByRole("button", { name: "More for Under way" }));
    const remove = await body().findByRole("menuitem", { name: /^Delete/ });
    await waitFor(() => expect(remove).toBeVisible());
    await expect(remove).toHaveAttribute("aria-disabled", "true");
    await expect(remove).toHaveTextContent("Each part keeps at least one.");
  },
});

/** Its Tasks get the first one left in its part, a line says so, and Undo is there. */
export const StatusDeleted = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "State");
    await userEvent.click(panel.getByRole("button", { name: "More for Given up" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Delete" }));
    const said = await body().findByText("Given up is deleted. Its Task moved to Done.");
    await waitFor(() => expect(said).toBeVisible());
    await expect(optionNames(loaded, picked.state)).not.toContain("Given up");
    await expect(
      canvas.getByRole("button", { name: "State of Sharpen the shears: Done", hidden: true }),
    ).toBeInTheDocument();
    await expect(body().getByRole("button", { name: "Undo", hidden: true })).toBeInTheDocument();
  },
});

/** Its Undo is over the open panel, which stays. */
export const DeletingUndone = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent, loaded }) => {
    const takenBack = fn(async (asked: { changes: number[] }) => ({ ...asked, left: [] }));
    (loaded.queryClient as QueryClient).setMutationDefaults(orpc.database.takeBack.mutationKey(), {
      mutationFn: takenBack,
    });
    const panel = await editColumn(canvas, userEvent, "Size");
    await userEvent.click(panel.getByRole("button", { name: "More for Small" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Delete" }));
    await body().findByText("Small is deleted, also from 2 rows.");
    await userEvent.click(body().getByRole("button", { name: "Undo", hidden: true }));
    await waitFor(() => expect(takenBack.mock.calls[0]?.[0]).toEqual({ changes: [8] }));
    await expect(panel.getByRole("textbox", { name: "Name" })).toBeVisible();
  },
});

/** Its name went to another one meanwhile: the line says what it is called now. */
export const UndoneUnderAnotherName = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent, loaded }) => {
    const queryClient = loaded.queryClient as QueryClient;
    const { id: page } = databasePage;
    const left = [{ what: "renamed", name: "Small", now: "Small 2", property: "Size" }];
    queryClient.setMutationDefaults(orpc.database.takeBack.mutationKey(), {
      mutationFn: async ({ changes }: { changes: number[] }) => ({
        changes,
        left: [{ page, left }],
      }),
    });
    const panel = await editColumn(canvas, userEvent, "Size");
    await userEvent.click(panel.getByRole("button", { name: "More for Small" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Delete" }));
    await body().findByText("Small is deleted, also from 2 rows.");
    await userEvent.click(body().getByRole("button", { name: "Undo", hidden: true }));
    const said = await body().findByText("Small is back as Small 2");
    await waitFor(() => expect(said).toBeVisible());
    await expect(body().getByText("Another one has its name by now.")).toBeVisible();
  },
});

/** A value of Tags goes from its rows, which keep the others. */
export const TagDeleted = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Needs");
    await userEvent.click(panel.getByRole("button", { name: "More for Dry weather" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Delete" }));
    const said = await body().findByText("Dry weather is deleted, also from 2 rows.");
    await waitFor(() => expect(said).toBeVisible());
    await expect(valueOf(loaded, fence!, picked.needs)).toEqual(
      ["Two people", "Van"].map((name) => optionIn(picked.needs, name).id),
    );
  },
});

/** A Status makes every row a Task at once, and its panel goes on with its statuses. */
export const StatusAdded = meta.story({
  ...gardenTasks({ rows: tenRows, properties: [] }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await nameIn(canvas, "Add a Property"));
    await userEvent.keyboard("State");
    const type = await body().findByRole("button", { name: /^Status/ });
    await expect(type).toHaveTextContent("Makes every row a Task");
    await userEvent.click(type);
    const panel = within(await body().findByRole("dialog", { name: "Property" }));
    await expect(panel.getByRole("textbox", { name: "Name" })).toHaveValue("State");
    await expect(panel.getByRole("textbox", { name: "Name of In progress" })).toBeVisible();
    const said = await body().findByText("Its 10 rows are Tasks now.");
    await waitFor(() => expect(said).toBeVisible());
    await expect(
      canvas.getByRole("button", { name: "State of Mend the fence: To do", hidden: true }),
    ).toBeInTheDocument();
  },
});

/** The types a new Property can have. A Database has only one Status. */
export const SecondStatus = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await nameIn(canvas, "Add a Property"));
    const panel = within(await body().findByRole("dialog", { name: "New Property" }));
    const type = panel.getByRole("button", { name: /^Status/ });
    await expect(type).toBeDisabled();
    await expect(type).toHaveTextContent("State is one already");
  },
});

/** What links may lead to. */
export const PanelOfPages = meta.story({
  ...gardenTasks({ rows: tenRows }),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Plans");
    await userEvent.click(panel.getByRole("button", { name: "Links to: Any Page" }));
    await userEvent.click(
      await body().findByRole("menuitem", { name: "loom-reimagined / People" }),
    );
    await userEvent.click(panel.getByRole("checkbox", { name: "Only one Page" }));
    await expect(await panel.findByRole("button", { name: "Links to: People" })).toBeVisible();
    await waitFor(() =>
      expect(setupOf(loaded, picked.plans)).toMatchObject({ linksTo: people.id, single: true }),
    );
  },
});

/** A limit waits until every link that is there fits, and says how many rows are in the way. */
export const LimitThatDoesNotFit = meta.story({
  ...gardenTasks(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Plans");
    await userEvent.click(panel.getByRole("checkbox", { name: "Only one Page" }));
    await expect(
      await panel.findByText("Couldn't limit it to one Page: 1 row links to several."),
    ).toBeVisible();
    await expect(panel.getByRole("checkbox", { name: "Only one Page" })).not.toBeChecked();
    await userEvent.click(panel.getByRole("button", { name: "Links to: Any Page" }));
    await userEvent.click(
      await body().findByRole("menuitem", { name: "loom-reimagined / People" }),
    );
    await expect(
      await panel.findByText("Couldn't limit it to People: 3 rows link to other Pages."),
    ).toBeVisible();
    await expect(setupOf(loaded, picked.plans)).not.toHaveProperty("linksTo");
  },
});

/** "Edit values" in the list goes to the panel, at the value it was opened from. */
export const FromAValueToItsSetup = meta.story({
  ...gardenTasks({ at: fence!.page }),
  play: async ({ canvas, userEvent }) => {
    await filling(canvas, userEvent, "Needs of Mend the fence");
    await userEvent.click(body().getByRole("option", { name: "Edit values" }));
    const panel = within(await body().findByRole("dialog", { name: "Property" }));
    await expect(panel.getByRole("textbox", { name: "Name" })).toHaveValue("Needs");
    await userEvent.keyboard("{Escape}");
    await expect(await value(canvas, "Needs of Mend the fence")).toHaveFocus();
  },
});

// ---------------------------------------------------------------- on a phone

export const TasksOnAPhone = meta.story({
  ...gardenTasks(),
  globals: phone,
  play: async ({ canvas }) => {
    const list = within(await canvas.findByRole("list", { name: "Table" }));
    await expect(list.getByRole("link", { name: /Mend the fence/ })).toHaveTextContent(
      "A weekend, Dry weather, Two people, Van, Under way",
    );
  },
});

export const RowPageOnAPhone = meta.story({
  ...gardenTasks({ at: fence!.page }),
  globals: phone,
  play: async ({ canvas }) => {
    await expect(await value(canvas, "State of Mend the fence")).toHaveTextContent("Under way");
  },
});

export const TagsOnAPhone = meta.story({
  ...gardenTasks({ at: fence!.page }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const panel = await filling(canvas, userEvent, "Needs of Mend the fence");
    await userEvent.click(panel.getByRole("option", { name: "Gloves" }));
    await expect(await panel.findByRole("option", { name: "Gloves (picked)" })).toBeVisible();
  },
});

/** A value with its colour and its "…" beside its name, each as large as a thumb. */
export const ColorsOnAPhone = meta.story({
  ...gardenTasks({ at: fence!.page, properties: coloured }),
  globals: { ...phone, language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Needs" }));
    const panel = within(await body().findByRole("dialog", { name: "Eigenschaft" }));
    await userEvent.click(panel.getByRole("button", { name: "Farbe von Ladder: Orange" }));
    await expect(await body().findByRole("menuitem", { name: "Keine Farbe" })).toBeVisible();
  },
});

/** The statuses as a sheet, with "…" in place of dragging. */
export const StatusesOnAPhone = meta.story({
  ...gardenTasks({ at: fence!.page }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "State" }));
    const panel = within(await body().findByRole("dialog", { name: "Property" }));
    await expect(panel.getByRole("button", { name: "More for Under way" })).toBeVisible();
  },
});

/** What became of the Tasks is said at the top, so that the sheet stays free. */
export const StatusDeletedOnAPhone = meta.story({
  ...gardenTasks({ at: fence!.page }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "State" }));
    const sheet = await body().findByRole("dialog", { name: "Property" });
    await userEvent.click(within(sheet).getByRole("button", { name: "More for Given up" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Delete" }));
    const said = await body().findByText("Given up is deleted. Its Task moved to Done.");
    await waitFor(() => expect(said).toBeVisible());
    await waitFor(() =>
      expect(said.getBoundingClientRect().bottom).toBeLessThan(sheet.getBoundingClientRect().top),
    );
  },
});
