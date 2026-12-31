import { heldFile } from "@loom/contract";
import { expect, waitFor, within } from "storybook/test";
import {
  body,
  editColumn,
  gardenJobs,
  known,
  phone,
  value,
  valueOf,
} from "../../.storybook/database-story.ts";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import {
  gardenPhoto,
  halfSent,
  sampleId,
  type SampleAttachmentServer,
} from "../attachments/attachment-samples.ts";
import { jobs, property, tenRows } from "./database-samples.ts";

// Files as a Property: pictures small in the row and others by their names, over a list with
// the way to add more, to open one and to take one out.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const receipts = property(53, "Receipts", "files");
const bill = heldFile({ id: sampleId(21), name: "Hardware store.pdf" });
const photo = heldFile({ id: sampleId(22), name: "The new hinge.jpg" });
const other = heldFile({ id: sampleId(23), name: "Before.jpg" });
const list = heldFile({ id: sampleId(24), name: "What is left to buy for the shed.xlsx" });
const held = [[photo, bill], [photo, other], [list]];
const rows = tenRows.slice(0, 5).map((row, index) => ({
  ...row,
  values: { ...row.values, ...(held[index] ? { [receipts.id]: held[index] } : {}) },
}));
const properties = [receipts, jobs.who];
const [first, , , fourth] = rows as [
  (typeof rows)[0],
  (typeof rows)[0],
  (typeof rows)[0],
  (typeof rows)[0],
];

const panel = async () => within(await body().findByRole("dialog"));
const cell = (canvas: Canvas, row: (typeof rows)[0]) =>
  value(canvas, `Receipts of ${row.page.title}`);
const small = (name: string, words = name) => new File([words], name);
function carrying(files: File[]): DataTransfer {
  const data = new DataTransfer();
  for (const each of files) data.items.add(each);
  return data;
}
const drag = (type: "dragover" | "drop", on: Element, dataTransfer: DataTransfer) =>
  on.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
const namesIn = (given: unknown) =>
  Array.isArray(given) ? given.map((each: string) => each.slice(65)) : given;

export const InATable = meta.story({
  ...gardenJobs({ rows, properties }),
  play: async ({ canvas }) => {
    await expect(await cell(canvas, first)).toHaveAccessibleName(
      `Receipts of ${first.page.title}: The new hinge.jpg, Hardware store.pdf`,
    );
    await expect(await canvas.findByText("Hardware store.pdf")).toBeVisible();
  },
});

export const InGerman = meta.story({
  ...gardenJobs({ rows, properties }),
  globals: { language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /The new hinge.jpg, Hard/ }));
    const files = await panel();
    await expect(files.getByRole("button", { name: "Dateien hinzufügen" })).toBeVisible();
  },
});

/** A PDF and a picture open, any other file is saved. One is taken out by its ×. */
export const ItsFiles = meta.story({
  ...gardenJobs({ rows, properties }),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await cell(canvas, first));
    const files = await panel();
    await expect(files.getByRole("link", { name: "Hardware store.pdf" })).toHaveAttribute(
      "target",
      "_blank",
    );
    await expect(files.getByRole("button", { name: "Add files" })).toHaveFocus();
    await userEvent.click(files.getByRole("button", { name: "Take out The new hinge.jpg" }));
    await waitFor(() => expect(valueOf(loaded, first, receipts)).toEqual([bill]));
    await expect(files.getByRole("button", { name: "Add files" })).toHaveFocus();
  },
});

/** Picked in the panel. What is there already stays, and the same content isn't added twice. */
export const Added = meta.story({
  ...gardenJobs({ rows, properties }),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await cell(canvas, first));
    await panel();
    const picker = document.querySelector<HTMLInputElement>("[data-slot=panel] input[type=file]")!;
    const guarantee = small("Guarantee.txt", "Two years");
    await userEvent.upload(picker, [guarantee, small("the same.txt", "Two years")]);
    await waitFor(() =>
      expect(namesIn(valueOf(loaded, first, receipts))).toEqual([
        "The new hinge.jpg",
        "Hardware store.pdf",
        "Guarantee.txt",
      ]),
    );
    const { arrived } = loaded.attachments as SampleAttachmentServer;
    await waitFor(() => expect(arrived.size).toBe(1));
  },
});

/** Dropped right on the value, without opening it. Beside one a drop does nothing. */
export const Dropped = meta.story({
  ...gardenJobs({ rows, properties }),
  play: async ({ canvas, loaded }) => {
    const empty = await cell(canvas, fourth);
    const data = carrying([await gardenPhoto("shed.svg")]);
    drag("dragover", empty, data);
    await waitFor(() => expect(empty).toHaveAttribute("data-over"));
    drag("drop", empty, data);
    await waitFor(() => expect(namesIn(valueOf(loaded, fourth, receipts))).toHaveLength(1));
    const title = canvas.getByRole("rowheader", { name: fourth.page.title });
    await expect(drag("drop", title, data)).toBe(false);
  },
});

const standing = gardenJobs({
  rows: [{ ...first, values: { [receipts.id]: [photo, bill, list] } }],
  properties,
});
/** On their way, refused, and gone: each says how it stands. */
export const HowTheyStand = meta.story({
  ...standing,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await cell(canvas, first));
    const files = await panel();
    await expect(await files.findByText("Sending: 40%")).toBeVisible();
    await expect(files.getByText("Not sent")).toBeVisible();
    await expect(files.getByRole("button", { name: /Try again to send/ })).toBeVisible();
    await expect(
      await files.findByText(/What is left to buy for the shed.xlsx is missing/),
    ).toBeVisible();
  },
  beforeEach: [
    standing.beforeEach,
    ({ loaded }: { loaded: Loaded }) => {
      halfSent(22, 0.4);
      halfSent(21, 0.2, { trouble: "refused" });
      (loaded.attachments as SampleAttachmentServer).stands.set(sampleId(24), "missing");
    },
  ],
});

export const OnARowsPage = meta.story({
  ...gardenJobs({ rows, properties, at: first.page }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Hardware store.pdf")).toBeVisible();
  },
});

/** It becomes no other type, and nothing in its panel is to be set up but its name. */
export const ItsPanel = meta.story({
  ...gardenJobs({ rows, properties }),
  play: async ({ canvas, userEvent, loaded }) => {
    const setup = await editColumn(canvas, userEvent, "Receipts");
    await expect(setup.getByRole("button", { name: "Type: Files" })).toBeVisible();
    await expect(known(loaded).setup.properties).toHaveLength(2);
  },
});

export const OnAPhone = meta.story({
  ...gardenJobs({ rows, properties, at: first.page }),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await cell(canvas, first));
    const files = await panel();
    await expect(files.getByRole("button", { name: "Add files" })).toBeVisible();
  },
});
