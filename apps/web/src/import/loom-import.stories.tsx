import type { ArrivedFile, PagesImported } from "@loom/contract";
import { t } from "@loom/language";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, screen, waitFor, within } from "storybook/test";
import { appAt, cornerMore, seeded } from "../../.storybook/app-at.ts";
import { gardenJobs, phone } from "../../.storybook/database-story.ts";
import preview from "../../.storybook/preview.tsx";
import { beds, seedTrash } from "../../.storybook/trash-data.ts";
import { databasePage } from "../databases/database-samples.ts";
import { orpc } from "../rpc/client.ts";
import { askToImport, useImport } from "./import-store.ts";
import { arriving } from "./loom-file.ts";

// "Import…" with a Loom file, whose Pages come back as they were: into a Project, a Page or
// a Database, or from Settings into new Projects, and each state its dialog reaches. What it
// does with a CSV file is in import.stories.tsx.

const arrived: ArrivedFile = {
  id: "f1000000-0000-4000-8000-000000000001",
  name: "House",
  madeAt: new Date("2026-12-07T09:05:00").getTime(),
  pages: 12,
  projects: ["House"],
  instructed: false,
  missing: 0,
  elsewhere: [],
};
const made: PagesImported = {
  pages: [beds.id],
  projects: [],
  changes: [100, 101],
  left: [],
};

const sent = fn();
const asked = fn();
const letGo = fn();

/** Loom's server, which says this of the file and has made what it is asked to. */
const server = (file: Partial<ArrivedFile> = {}, done: Partial<PagesImported> = {}) =>
  seeded((queryClient: QueryClient) => {
    for (const each of [sent, asked, letGo]) each.mockReset();
    sent.mockResolvedValue({ ...arrived, ...file });
    asked.mockResolvedValue({ ...made, ...done });
    useImport.setState(useImport.getInitialState(), true);
    queryClient.setMutationDefaults(arriving.mutationKey, {
      mutationFn: async (given: unknown) => sent(given),
    });
    queryClient.setMutationDefaults(orpc.pageImport.run.mutationKey(), {
      mutationFn: async (input: unknown) => asked(input),
    });
    queryClient.setMutationDefaults(orpc.pageImport.letGo.mutationKey(), {
      mutationFn: async (input: unknown) => void letGo(input),
    });
    queryClient.setMutationDefaults(orpc.database.takeBack.mutationKey(), {
      mutationFn: async (input: unknown) => {
        asked(input);
        return { changes: [], left: [], trashed: [beds.id] };
      },
    });
    return () => useImport.setState(useImport.getInitialState(), true);
  });

const inProject = (...given: Parameters<typeof server>) => ({
  ...appAt("/projects/garden"),
  beforeEach: [seeded(seedTrash([])), server(...given)],
});
const inSettings = (...given: Parameters<typeof server>) => ({
  ...appAt("/settings#export"),
  beforeEach: [seeded(seedTrash([])), server(...given)],
});

const meta = preview.meta({
  ...appAt("/projects/garden"),
  parameters: { ...appAt("/projects/garden").parameters, layout: "fullscreen" },
});

type Canvas = ReturnType<typeof within>;
interface Play {
  canvas: Canvas;
  userEvent: {
    click: (on: Element) => Promise<void>;
    upload: (on: HTMLElement, file: File) => Promise<void>;
  };
}

async function dialogNamed(name: string) {
  const dialog = await screen.findByRole("dialog", { name });
  await waitFor(() => expect(dialog).toBeVisible());
  return within(dialog);
}
const fileNamed = (name: string, says = "its bytes") => new File([says], name);
/** By "Import…" in the "…" of the page that shows. */
async function open({ canvas, userEvent }: Play, name = "Import into Garden") {
  await userEvent.click(await cornerMore(canvas));
  await userEvent.click(await screen.findByRole("menuitem", { name: "Import…" }));
  return dialogNamed(name);
}
async function pick(play: Play, file = fileNamed("House.loom")) {
  const dialog = await open(play);
  await play.userEvent.upload(dialog.getByLabelText("Loom file or CSV file"), file);
  return dialog;
}
async function openInSettings({ canvas, userEvent }: Play) {
  await userEvent.click(await canvas.findByRole("button", { name: "Import…" }));
  return dialogNamed("Import Pages");
}
const isClosed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

/** In the "…" of a Project. It says which files there are, and where one comes from. */
export const IntoAProject = meta.story({
  ...inProject(),
  play: async (play) => {
    const dialog = await open(play);
    await expect(
      dialog.getByText(/^Pages from a Loom file come back exactly as they were\./),
    ).toBeVisible();
    await expect(dialog.getByText(/^A Loom file ends in \.loom\./)).toBeVisible();
    await waitFor(() =>
      expect(dialog.getByRole("button", { name: "Choose a file…" })).toHaveFocus(),
    );
  },
});

/** In the "…" of a Page: what comes goes inside it. */
export const IntoAPage = meta.story({
  ...appAt(`/pages/${beds.id}`),
  beforeEach: [seeded(seedTrash([])), server()],
  play: async (play) => {
    await open(play, "Import into “Beds”");
  },
});

/** What is in the file, before anything is made of it. */
export const WhatIsInIt = meta.story({
  ...inProject(),
  play: async (play) => {
    const dialog = await pick(play);
    await dialog.findByText("“House”, 12 Pages, exported Mon, 7 Dec, 09:05.");
    await expect(
      dialog.getByText("House.loom. Nothing is made until you press Import."),
    ).toBeVisible();
    await expect(
      dialog.getByText("They come in as new Pages. What is here already stays as it is."),
    ).toBeVisible();
    await waitFor(() =>
      expect(dialog.getByRole("button", { name: "Import 12 Pages" })).toHaveFocus(),
    );
    await expect(asked).not.toHaveBeenCalled();
  },
});

/** It closes the dialog, opens the Page and says so. */
export const Imported = meta.story({
  ...inProject(),
  play: async (play) => {
    const dialog = await pick(play);
    await play.userEvent.click(await dialog.findByRole("button", { name: "Import 12 Pages" }));
    await isClosed();
    await expect(asked).toHaveBeenCalledWith({
      id: arrived.id,
      into: { place: { projectId: "garden", workspaceId: null, parentId: null } },
    });
    await screen.findByText("Imported 12 Pages");
    await screen.findByText("At the top of Garden.");
    await play.canvas.findByRole("heading", { name: "Beds" });
  },
});

/** One Undo takes back all of it. */
export const TakenBack = meta.story({
  ...inProject(),
  play: async (play) => {
    const dialog = await pick(play);
    await play.userEvent.click(await dialog.findByRole("button", { name: "Import 12 Pages" }));
    await play.userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(asked).toHaveBeenLastCalledWith({ changes: [100, 101], withPages: true }),
    );
  },
});

/** Closed without an import, the server need not keep the file. */
export const LeftAlone = meta.story({
  ...inProject(),
  play: async (play) => {
    const dialog = await pick(play);
    await dialog.findByRole("button", { name: "Import 12 Pages" });
    await play.userEvent.click(dialog.getByRole("button", { name: "Close" }));
    await isClosed();
    await expect(letGo).toHaveBeenCalledWith({ id: arrived.id });
  },
});

/** In a Database they are rows. What it has no Property for is named once it is done. */
export const IntoADatabase = meta.story({
  ...gardenJobs(),
  beforeEach: [gardenJobs().beforeEach, server({ pages: 1, name: "Paint" }, { left: ["Price"] })],
  play: async ({ canvas, userEvent }) => {
    await canvas.findByRole("heading", { name: databasePage.title });
    askToImport({ databaseId: databasePage.id });
    const dialog = await dialogNamed("Import into “Jobs in the garden”");
    const input = dialog.getByLabelText("Loom file or CSV file");
    await userEvent.upload(input, fileNamed("Paint.loom"));
    await dialog.findByText("They become rows of “Jobs in the garden”.");
    await userEvent.click(dialog.getByRole("button", { name: "Import 1 Page" }));
    await isClosed();
    await screen.findByText(
      "At the top of “Jobs in the garden”. There was no place for the values of “Price”.",
    );
  },
});

const whole: Partial<ArrivedFile> = {
  name: "Loom",
  pages: 340,
  projects: ["House", "Barn", "Everything else"],
  instructed: true,
  missing: 3,
  elsewhere: ["Ada", "What the frost took in the winter before last", "", "Soil", "Wood"],
};

/** From Settings: each Project in the file becomes a new one. Here is all it can have to say. */
export const IntoNewProjects = meta.story({
  ...inSettings(whole),
  play: async (play) => {
    const dialog = await openInSettings(play);
    await play.userEvent.upload(dialog.getByLabelText("Loom file"), fileNamed("Loom.loom"));
    await dialog.findByText("They go into new Projects: House, Barn and Everything else.");
    await expect(
      dialog.getByText("The Projects' instructions for Claude come along."),
    ).toBeVisible();
    await expect(
      dialog.getByText("3 pictures and files were missing when this was exported."),
    ).toBeVisible();
    await expect(
      dialog.getByText(
        "Links lead to 5 Pages that are neither in the file nor here: “Ada”, “What the frost took in the winter before last”, “Untitled” and 2 more.",
      ),
    ).toBeVisible();
  },
});

const inNewProjects = (file: Partial<ArrivedFile>, projects: string[]) => ({
  ...appAt("/settings#export"),
  beforeEach: [
    seeded(seedTrash([])),
    server(file, { projects }),
    seeded((queryClient: QueryClient) =>
      queryClient.setMutationDefaults(orpc.project.remove.mutationKey(), {
        mutationFn: async (input: unknown) => asked(input),
      }),
    ),
  ],
});

export const InANewProject = meta.story({
  ...inNewProjects({}, ["docs"]),
  play: async (play) => {
    const dialog = await openInSettings(play);
    await play.userEvent.upload(dialog.getByLabelText("Loom file"), fileNamed("House.loom"));
    await dialog.findByText("They go into a new Project, House.");
    await play.userEvent.click(dialog.getByRole("button", { name: "Import 12 Pages" }));
    await isClosed();
    await expect(asked).toHaveBeenCalledWith({ id: arrived.id, into: { projects: "new" } });
    await screen.findByText("In the new Project House.");
  },
});

/** One Undo takes all new Projects away again, with their Pages, and one brings them back. */
export const NewProjectsTakenBack = meta.story({
  ...inNewProjects({ projects: ["Garden", "loom-docs"] }, ["garden", "docs"]),
  play: async (play) => {
    const dialog = await openInSettings(play);
    await play.userEvent.upload(dialog.getByLabelText("Loom file"), fileNamed("House.loom"));
    await play.userEvent.click(await dialog.findByRole("button", { name: "Import 12 Pages" }));
    await play.userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await screen.findByText(/^Removed (Garden and loom-docs|loom-docs and Garden)$/);
    await expect(screen.getByText("They are in the Trash.")).toBeInTheDocument();
    for (const id of ["garden", "docs"]) await expect(asked).toHaveBeenCalledWith({ id });
  },
});

/** Several Projects in one file, which all come into this one. */
export const FromSeveralProjects = meta.story({
  ...inProject({ ...whole, missing: 0, elsewhere: [] }),
  play: async (play) => {
    const dialog = await pick(play, fileNamed("Loom.loom"));
    await dialog.findByText(
      "They were in House, Barn and Everything else, and all of them go here.",
    );
  },
});

/** The same as in `IntoNewProjects`, in German, whose words are longer, on a phone. */
export const InGermanOnAPhone = meta.story({
  ...inSettings(whole),
  globals: { ...phone, language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Importieren …" }));
    const dialog = await dialogNamed("Seiten importieren");
    await userEvent.upload(dialog.getByLabelText("Loom-Datei"), fileNamed("Loom.loom"));
    await dialog.findByText("„Loom“, 340 Seiten, exportiert Mo., 7. Dez., 09:05.");
    await expect(dialog.getByRole("button", { name: "340 Seiten importieren" })).toBeVisible();
  },
});

/** A large file takes a while to arrive. */
export const OnItsWay = meta.story({
  ...inProject(),
  play: async (play) => {
    sent.mockReturnValue(new Promise(() => {}));
    const dialog = await pick(play);
    await expect(await dialog.findByText("Reading the file…")).toBeVisible();
  },
});

/** The Pages and their pictures take a while to come in. */
export const UnderWay = meta.story({
  ...inProject(whole),
  play: async (play) => {
    asked.mockReturnValue(new Promise(() => {}));
    const dialog = await pick(play);
    await play.userEvent.click(await dialog.findByRole("button", { name: "Import 340 Pages" }));
    const words = "Making the Pages, with their pictures and files…";
    await expect(await dialog.findByText(words, {}, { timeout: 5000 })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Import 340 Pages" })).toBeDisabled();
  },
});

/** Who closed the dialog meanwhile stays where they are, and hears that it is done. */
export const DoneWhileClosed = meta.story({
  ...inProject(),
  play: async (play) => {
    const { promise, resolve } = Promise.withResolvers<PagesImported>();
    asked.mockReturnValue(promise);
    const dialog = await pick(play);
    await play.userEvent.click(await dialog.findByRole("button", { name: "Import 12 Pages" }));
    await play.userEvent.click(dialog.getByRole("button", { name: "Close" }));
    await isClosed();
    resolve(made);
    await screen.findByText("Imported 12 Pages");
    await expect(await play.canvas.findByRole("heading", { name: "Garden" })).toBeVisible();
  },
});

/** The server says why it isn't one, as of an export as Markdown, and another can be picked. */
export const NoLoomFile = meta.story({
  ...inProject(),
  play: async (play) => {
    const why = t("refused.pageImports.noLoomFile");
    sent.mockRejectedValue(new Error(why));
    const dialog = await pick(play, fileNamed("House.zip"));
    await expect(await dialog.findByRole("alert")).toHaveTextContent(why);
    await expect(dialog.getByRole("button", { name: "Choose another file…" })).toBeVisible();
  },
});

/** A single Markdown file would be read as a CSV file otherwise. */
export const MarkdownFile = meta.story({
  ...inProject(),
  play: async (play) => {
    const dialog = await pick(play, fileNamed("House.md", "# House"));
    await expect(await dialog.findByRole("alert")).toHaveTextContent(
      "Loom can't import Markdown. Export the Page once more, and pick “To import into Loom”.",
    );
    await expect(sent).not.toHaveBeenCalled();
  },
});

/** In Settings there is no Database for one, and it says where there is. */
export const CsvFileInSettings = meta.story({
  ...inSettings(),
  play: async (play) => {
    const dialog = await openInSettings(play);
    await play.userEvent.upload(dialog.getByLabelText("Loom file"), fileNamed("jobs.csv"));
    await expect(await dialog.findByRole("alert")).toHaveTextContent(
      "A CSV file becomes rows of a Database. Pick “Import…” in the “…” of a Database, a Page or a Project.",
    );
    await expect(sent).not.toHaveBeenCalled();
  },
});

/** A CSV file becomes a new Database there. */
export const CsvFile = meta.story({
  ...inProject(),
  play: async (play) => {
    const dialog = await pick(play, fileNamed("Jobs_2027.csv", "Job;Who\nDig the pond;Kim\n"));
    await expect(await dialog.findByRole("textbox", { name: "Name" })).toHaveValue("Jobs 2027");
    await expect(dialog.getByRole("button", { name: "Import 1 row" })).toBeEnabled();
  },
});

/** The server couldn't: the dialog stays, with why, and nothing was made. */
export const CouldntImport = meta.story({
  ...inProject(),
  play: async (play) => {
    asked.mockRejectedValue(new TypeError("Failed to fetch"));
    const dialog = await pick(play);
    await play.userEvent.click(await dialog.findByRole("button", { name: "Import 12 Pages" }));
    await expect(await dialog.findByRole("alert")).toHaveTextContent("Loom can't be reached.");
    await expect(dialog.getByRole("button", { name: "Import 12 Pages" })).toBeEnabled();
  },
});
