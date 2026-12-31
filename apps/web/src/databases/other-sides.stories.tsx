import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within } from "storybook/test";
import { appAt } from "../../.storybook/app-at.ts";
import { body, editColumn, known, nameIn, phone, value } from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { seedSidebar } from "../../.storybook/sidebar-data.ts";
import { AskedOfPages } from "../chats/asked-of-pages.tsx";
import { pagesQuery } from "../pages/pages-query.ts";
import { property } from "./database-samples.ts";
import {
  fourSpecs,
  linkedPages,
  ofSpecs,
  ofTasks,
  seedSpecs,
  seedTasks,
  sevenTasks,
  specsPage,
  tasksPage,
} from "./linked-samples.ts";

// The other side of a link: Specs that show which Tasks link to them, in a Property that is
// switched on where the Tasks say which Spec they are for. What is changed on one side is
// changed on both.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const { spec, hours } = ofTasks;
const tasks = property(44, "Tasks", "pages", { mirrors: spec.id, linksTo: tasksPage.id });
const [search, , , windows] = fourSpecs;

/** The app at the Specs, which show their Tasks. */
function linked({
  at = specsPage.id,
  shows = true,
  single = false,
  tasksKnown = true,
}: { at?: string; shows?: boolean; single?: boolean; tasksKnown?: boolean } = {}) {
  return {
    ...appAt(`/pages/${at}`),
    beforeEach: ({ loaded }: { loaded: Loaded }) => {
      const queryClient = loaded.queryClient as QueryClient;
      const undo = seedSidebar(queryClient);
      queryClient.setQueryData(pagesQuery.queryKey, linkedPages());
      seedTasks(queryClient, tasksKnown ? sevenTasks : null, [{ ...spec, single }, hours]);
      seedSpecs(queryClient, shows ? [tasks, ofSpecs.hours] : [ofSpecs.hours]);
      return undo;
    },
  };
}

const says = (canvas: Canvas, label: string, words: string) =>
  waitFor(async () =>
    expect(await value(canvas, label)).toHaveAccessibleName(`${label}: ${words}`),
  );
/** What a Task links to now. */
const specsOf = (loaded: Loaded, task: number) =>
  known(loaded, tasksPage.id).rows.find(({ page }) => page === sevenTasks[task]!.page.id)?.values[
    spec.id
  ];
const showThere = (panel: Canvas, name = "Show in Specs too") =>
  panel.findByRole("switch", { name });

/** Each Spec shows the Tasks that link to it, and one that has none is empty. */
export const InATable = meta.story({
  ...linked(),
  play: async ({ canvas }) => {
    await says(canvas, "Tasks of Dark reading", "Pick the colors, Check the contrast");
    await says(canvas, "Hours of Dark reading", "3");
    await expect(
      await canvas.findByRole("button", { name: /^Tasks of Two windows/ }),
    ).toBeVisible();
  },
});

/** A Task that is picked here links here, and keeps the Spec it had. */
export const PickingOne = meta.story({
  ...linked(),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /^Tasks of Two windows/ }));
    await userEvent.type(await body().findByRole("combobox"), "contrast{Enter}{Escape}");
    await says(canvas, "Tasks of Two windows", "Check the contrast");
    await says(canvas, "Tasks of Dark reading", "Pick the colors, Check the contrast");
    await expect(specsOf(loaded, 5)).toEqual([fourSpecs[1]!.page.id, windows!.page.id]);
  },
});

/** Where a Task is for one Spec at most, it leaves the one it had. */
export const PickingOneThatLeaves = meta.story({
  ...linked({ single: true }),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /^Tasks of Two windows/ }));
    await userEvent.type(await body().findByRole("combobox"), "contrast{Enter}{Escape}");
    await says(canvas, "Tasks of Two windows", "Check the contrast");
    await says(canvas, "Tasks of Dark reading", "Pick the colors");
    await expect(specsOf(loaded, 5)).toEqual([windows!.page.id]);
  },
});

/** One that is taken out links here no more. */
export const TakingOneOut = meta.story({
  ...linked(),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await value(canvas, "Tasks of Dark reading"));
    await userEvent.click(await body().findByRole("button", { name: "Take out Pick the colors" }));
    await userEvent.keyboard("{Escape}");
    await says(canvas, "Tasks of Dark reading", "Check the contrast");
    await waitFor(() => expect(specsOf(loaded, 4)).toBeUndefined());
  },
});

/** Until the Tasks are known, none can be picked: that would put out all the others. */
export const NotKnownYet = meta.story({
  ...linked({ tasksKnown: false }),
  play: async ({ canvas }) => {
    await nameIn(canvas, "Tasks");
    await expect(canvas.queryByRole("button", { name: /^Tasks of/ })).toBeNull();
    await expect(canvas.getAllByText("…").length).toBeGreaterThan(0);
  },
});

/** On the Spec's own page. */
export const OnASpec = meta.story({
  ...linked({ at: search!.page.id }),
  play: async ({ canvas }) =>
    says(
      canvas,
      "Tasks of Search in every Page",
      "Read the words of a Page, Rank what is found, Show where it was found, Search while typing",
    ),
});

/** Its panel says where it comes from. What it can link to is set up there. */
export const PanelOfTheOtherSide = meta.story({
  ...linked(),
  play: async ({ canvas, userEvent }) => {
    const panel = await editColumn(canvas, userEvent, "Tasks");
    await expect(
      panel.getByText(
        "Shows the Pages from Tasks that link here as “Spec”. What you change here changes there.",
      ),
    ).toBeVisible();
    await expect(panel.queryByRole("button", { name: /^Links to/ })).toBeNull();
    await expect(panel.queryByRole("button", { name: /^Type/ })).toBeNull();
  },
});

/** Switched on at the link, the Specs get a Property for it. */
export const SwitchedOn = meta.story({
  ...linked({ at: tasksPage.id, shows: false }),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Spec");
    await expect(await showThere(panel)).not.toBeChecked();
    await userEvent.click(await showThere(panel));
    await waitFor(() => expect(body().getByText("Specs shows “Tasks” now.")).toBeVisible());
    await expect(await showThere(panel)).toBeChecked();
    const { setup } = known(loaded, specsPage.id);
    const added = setup.properties.at(-1)!;
    await expect(added).toMatchObject({ name: "Tasks", mirrors: spec.id });
    await expect(setup.views[0]!.shown).toContain(added.id);
  },
});

/** Switched off, that Property goes into the Trash, and the links stay. */
export const SwitchedOff = meta.story({
  ...linked({ at: tasksPage.id }),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Spec");
    await expect(await showThere(panel)).toBeChecked();
    await userEvent.click(await showThere(panel));
    await waitFor(() => expect(body().getByText("Tasks is in the Trash.")).toBeVisible());
    await expect(await showThere(panel)).not.toBeChecked();
    await expect(specsOf(loaded, 4)).toEqual([fourSpecs[1]!.page.id]);
  },
});

/** While its other side shows somewhere, a link stays with that Database. */
export const LinksThereAlone = meta.story({
  ...linked({ at: tasksPage.id }),
  play: async ({ canvas, userEvent }) => {
    const panel = await editColumn(canvas, userEvent, "Spec");
    await userEvent.click(await panel.findByRole("button", { name: /^Links to/ }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Any Page" }));
    await expect(await panel.findByRole("alert")).toHaveTextContent(
      "The Database it links to shows the other side of it as “Tasks”. Delete that first.",
    );
  },
});

/** On a phone, the Specs and one of their Tasks being picked. */
export const PickingOnAPhone = meta.story({
  ...linked({ at: search!.page.id }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await value(canvas, "Tasks of Search in every Page"));
    const panel = within(await body().findByRole("dialog", { name: /^Tasks of Search/ }));
    await expect(await panel.findByRole("link", { name: "Rank what is found" })).toBeVisible();
  },
});

/** The panel of a link in German, where the words are longest. */
export const InGerman = meta.story({
  ...linked({ at: tasksPage.id }),
  globals: { language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    const columns = await canvas.findByRole("group", { name: "Eigenschaften" });
    await userEvent.click(within(columns).getByRole("button", { name: "Spec" }));
    await userEvent.click(await body().findByRole("menuitem", { name: "Bearbeiten" }));
    const panel = within(await body().findByRole("dialog", { name: "Eigenschaft" }));
    await expect(await showThere(panel, "Auch in Specs anzeigen")).toBeChecked();
  },
});

/** What Claude asks before it adds one, where a rule of the person's own has it ask. */
export const AskedByClaude = meta.story({
  parameters: { layout: "padded" },
  beforeEach: linked().beforeEach,
  render: () => (
    <AskedOfPages
      tool="change_database"
      input={{
        database: `/pages/${specsPage.id}`,
        add: [
          {
            name: "Work",
            type: "pages",
            linksTo: `/pages/${tasksPage.id}`,
            otherSideOf: "Spec",
          },
        ],
      }}
    />
  ),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText(/only from Tasks, the other side of Spec there$/),
    ).toBeVisible();
  },
});
