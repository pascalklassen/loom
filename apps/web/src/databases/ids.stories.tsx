import { expect, waitFor, within } from "storybook/test";
import {
  body,
  editColumn,
  gardenJobs,
  known,
  nameIn,
  phone,
  rowTitles,
} from "../../.storybook/database-story.ts";
import type { Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { jobs, property, tenRows, type SampleRow } from "./database-samples.ts";

// IDs: the number that Loom gives each row, with what the person has stand before it.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const number = property(61, "ID", "id");
const job = property(62, "Job", "id", { prefix: "JOB" });
const counted = (id: typeof number): SampleRow[] =>
  tenRows.map(({ page, values }, index) => ({
    page,
    values: { ...values, [id.id]: tenRows.length - index },
  }));
const withIds = (more: Parameters<typeof gardenJobs>[0] = {}) =>
  gardenJobs({ rows: counted(job), properties: [job, jobs.who, jobs.due], ...more });

const prefixOf = (loaded: Loaded, id: string) =>
  known(loaded).setup.properties.find((each) => each.id === id)?.prefix;

/** Each row has its own, which is only read. */
export const InATable = meta.story({
  ...withIds(),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: /^Job of .*: JOB-10$/ })).toBeVisible();
    await expect(canvas.getByRole("button", { name: /^Job of .*: JOB-1$/ })).toBeVisible();
  },
});

/** Without a prefix the number stands alone. */
export const WithoutAPrefix = meta.story({
  ...withIds({ rows: counted(number), properties: [number, jobs.who] }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: /^ID of .*: 10$/ })).toBeVisible();
  },
});

/** In a list it stands among what else a row says. */
export const InAList = meta.story({
  ...withIds({ views: [{ name: "List", layout: "list" }] }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/JOB-10/)).toBeVisible();
  },
});

export const OnItsPage = meta.story({
  ...withIds({ at: tenRows[0]!.page }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: /JOB-10$/ })).toBeVisible();
  },
});

/** A new one counts the rows that are there, and goes on to its prefix. */
export const ANewOne = meta.story({
  ...gardenJobs({ properties: [jobs.who] }),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await nameIn(canvas, "Add a Property"));
    await userEvent.click(await body().findByRole("button", { name: /^ID/ }));
    const panel = within(await body().findByRole("dialog", { name: "Property" }));
    const prefix = panel.getByRole("textbox", { name: "Prefix" });
    await expect(prefix).toHaveAccessibleDescription("12");
    await userEvent.type(prefix, "JOB-");
    await expect(prefix).toHaveAccessibleDescription("JOB-12");
    await userEvent.keyboard("{Enter}");
    const made = known(loaded).setup.properties.at(-1)!;
    // The dash is Loom's.
    await waitFor(() => expect(prefixOf(loaded, made.id)).toBe("JOB"));
    await expect(prefix).toHaveValue("JOB");
    await expect(await canvas.findByText("JOB-10")).toBeVisible();
  },
});

/** Among the types, with what it does beside it. */
export const ToPick = meta.story({
  ...gardenJobs({ properties: [jobs.who] }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await nameIn(canvas, "Add a Property"));
    const type = await body().findByRole("button", { name: /^ID/ });
    await expect(type).toHaveTextContent("Counts the rows");
    type.scrollIntoView({ block: "nearest" });
  },
});

/** Its panel: another prefix, and none again. */
export const ItsPrefix = meta.story({
  ...withIds(),
  play: async ({ canvas, userEvent, loaded }) => {
    const panel = await editColumn(canvas, userEvent, "Job");
    const prefix = panel.getByRole("textbox", { name: "Prefix" });
    await userEvent.clear(prefix);
    await userEvent.tab();
    await waitFor(() => expect(prefixOf(loaded, job.id)).toBeUndefined());
    await userEvent.type(prefix, "J{Enter}");
    await waitFor(() => expect(prefixOf(loaded, job.id)).toBe("J"));
    // It stays an ID.
    await expect(panel.getByRole("button", { name: "Type: ID" })).toBeVisible();
  },
});

export const ItsPrefixOnAPhone = meta.story({
  ...withIds({ at: tenRows[0]!.page }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    // A press on the value leads there as well.
    await userEvent.click(await canvas.findByRole("button", { name: /JOB-10$/ }));
    const panel = within(await body().findByRole("dialog", { name: "Property" }));
    await expect(panel.getByRole("textbox", { name: "Prefix" })).toHaveValue("JOB");
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  },
});

/** A View asks for one by its number, with or without the prefix. */
export const AskedFor = meta.story({
  ...withIds({
    views: [{ name: "Later", filters: [{ property: job.id, test: "more-than", value: 8 }] }],
  }),
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText("JOB-10")).toBeVisible();
    await expect(rowTitles(canvas)).toHaveLength(2);
    await userEvent.click(canvas.getByRole("button", { name: /^Filter/ }));
    const panel = within(await body().findByRole("dialog", { name: "Filter" }));
    const asked = panel.getByRole("textbox");
    await expect(asked).toHaveValue("JOB-8");
    await userEvent.clear(asked);
    await userEvent.type(asked, "job 9{Enter}");
    await waitFor(() => expect(canvas.queryByText("JOB-9")).toBeNull());
    await expect(canvas.getByText("JOB-10")).toBeVisible();
  },
});

export const InGerman = meta.story({
  ...withIds({ at: tenRows[0]!.page }),
  globals: { language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /JOB-10$/ }));
    const panel = within(await body().findByRole("dialog", { name: "Eigenschaft" }));
    await expect(panel.getByRole("textbox", { name: "Präfix" })).toHaveValue("JOB");
  },
});
