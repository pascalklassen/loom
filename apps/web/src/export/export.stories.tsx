import type { ExportAs, ExportOf, ExportStarted, ExportStatus } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, waitFor, within } from "storybook/test";
import { appAt, cornerMore, seeded } from "../../.storybook/app-at.ts";
import { gardenJobs } from "../../.storybook/database-story.ts";
import preview from "../../.storybook/preview.tsx";
import { beds, seedTrash } from "../../.storybook/trash-data.ts";
import { templates } from "../databases/database-samples.ts";
import { host } from "../host.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { orpc } from "../rpc/client.ts";
import { exportQuery } from "./export-query.ts";
import { useExport } from "./export-store.ts";

// "Export…" for a Page, a Project and everything, and each state its dialog reaches. The
// stories are in the desktop app but for those of a browser.

const phone = { viewport: { value: "phone" } };
const body = () => within(document.body);
const folder = "D:\\Notes\\Exports";

const garden: ExportOf = { kind: "project", id: "garden" };
const running: ExportStatus = {
  id: "e0000000-0000-4000-8000-000000000001",
  of: garden,
  as: "loom",
  name: "Garden",
  into: folder,
  state: "running",
  pages: { done: 0, all: 340 },
  size: 0,
  missing: 0,
  unread: [],
  folder: null,
  why: null,
  left: null,
};
const halfway: Partial<ExportStatus> = { pages: { done: 128, all: 340 }, size: 503_000_000 };
const done: Partial<ExportStatus> = {
  state: "done",
  pages: { done: 340, all: 340 },
  size: 1_310_000_000,
  folder: `${folder}\\Garden.loom`,
};

/** Says it as the server does while it goes on. */
let says: (change: Partial<ExportStatus>) => void;
/** Loom starts anew, and knows of no export. */
let startsAnew: () => void;
const asked = fn();
const picked = fn();

/** Loom's server, which has made none so far and starts one when it is asked to. */
const server = ({
  now = null,
  taken = false,
  free = "Garden 2.loom",
}: { now?: ExportStatus | null; taken?: boolean; free?: string } = {}) =>
  seeded((queryClient: QueryClient) => {
    useExport.setState(useExport.getInitialState(), true);
    asked.mockReset();
    picked.mockReset();
    picked.mockResolvedValue(folder);
    queryClient.setQueryData(exportQuery.queryKey, now);
    says = (change) =>
      queryClient.setQueryData(exportQuery.queryKey, (last) => last && { ...last, ...change });
    startsAnew = () => queryClient.setQueryData(exportQuery.queryKey, null);
    queryClient.setMutationDefaults(orpc.export.start.mutationKey(), {
      mutationFn: async (input: unknown): Promise<ExportStarted> => {
        const {
          of,
          as,
          folder: into = null,
          anyName,
        } = input as { of: ExportOf; as: ExportAs; folder?: string; anyName?: true };
        asked(input);
        if (taken && !anyName) {
          return {
            began: false,
            folder: `${folder}\\${as === "loom" ? "Garden.loom" : "Garden"}`,
            free,
          };
        }
        const pages = { done: 0, all: of.kind === "page" ? 2 : 340 };
        const status = { ...running, of, as, into, pages };
        queryClient.setQueryData(exportQuery.queryKey, status);
        return { began: true, status };
      },
    });
    queryClient.setMutationDefaults(orpc.export.stop.mutationKey(), {
      mutationFn: async () => says({ state: "stopped" }),
    });
    const { has, pickFolder } = host;
    host.has = (capability) => capability === "folderPicker";
    host.pickFolder = picked;
    return () => {
      Object.assign(host, { has, pickFolder });
      useExport.setState(useExport.getInitialState(), true);
    };
  });

const meta = preview.meta({
  ...appAt("/projects/garden"),
  parameters: { ...appAt("/projects/garden").parameters, layout: "fullscreen" },
  beforeEach: [seeded(seedTrash([])), server()],
});

type Canvas = ReturnType<typeof within>;
type Click = (on: Element) => Promise<void>;
interface Play {
  canvas: Canvas;
  userEvent: { click: Click };
}

async function openMenu({ canvas, userEvent }: Play) {
  await userEvent.click(await cornerMore(canvas));
  return within(await body().findByRole("menu"));
}
/** Opens it from the "…" of the page that shows. */
async function open(play: Play, name = "Export Garden") {
  const menu = await openMenu(play);
  await play.userEvent.click(menu.getByRole("menuitem", { name: "Export…" }));
  return dialogNamed(name);
}
async function dialogNamed(name: string) {
  const dialog = await body().findByRole("dialog", { name });
  await waitFor(() => expect(dialog).toBeVisible());
  return within(dialog);
}
/** The one with the word; the other is the × in the corner. */
const footerClose = (dialog: Canvas) => dialog.getAllByRole("button", { name: "Close" })[0]!;
/** Picks Markdown files. */
const toRead = ({ userEvent }: Play, dialog: Canvas) =>
  userEvent.click(dialog.getByRole("radio", { name: "To read without Loom" }));
/** Goes on until the export is under way. */
async function start(play: Play, as: ExportAs = "loom") {
  const dialog = await open(play);
  if (as === "markdown") await toRead(play, dialog);
  await play.userEvent.click(dialog.getByRole("button", { name: "Choose a folder…" }));
  return dialogNamed("Exporting Garden");
}

/** In a Page's "…", and in the "…" of its row in the sidebar. */
export const ItsPlaceInTheMenu = meta.story({
  ...appAt(`/pages/${beds.id}`),
  play: async ({ canvas, userEvent }) => {
    const nav = within(await canvas.findByRole("list", { name: "Projects" }));
    nav.getByRole("link", { name: "Beds" }).focus();
    await userEvent.click(nav.getByRole("button", { name: "More for Beds" }));
    await expect(await body().findByRole("menuitem", { name: "Export…" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    const menu = await openMenu({ canvas, userEvent });
    await expect(menu.getByRole("menuitem", { name: "Export…" })).toBeVisible();
  },
});

/** One Page, with what is inside it. */
export const APage = meta.story({
  ...appAt(`/pages/${beds.id}`),
  play: async (play) => {
    const dialog = await open(play, "Export “Beds”");
    await expect(dialog.getByText("The Page and the Page inside it.")).toBeVisible();
    const choose = dialog.getByRole("button", { name: "Choose a folder…" });
    await waitFor(() => expect(choose).toHaveFocus());
  },
});

/** A Database's Templates come along in a Loom file. They stay out of Markdown, and the dialog says so. */
export const ADatabaseWithTemplates = meta.story({
  ...gardenJobs({ templates: [templates.pruning] }),
  play: async (play) => {
    const name = "Jobs in the garden";
    // Its rows have a "…" of their own.
    const dialog = await open(play, `Export “${name}”`);
    await expect(dialog.getByText("The Page and the 11 Pages inside it.")).toBeVisible();
    await toRead(play, dialog);
    await expect(dialog.getByText("No Templates")).toBeVisible();
    await expect(dialog.getByText("The Page and the 10 Pages inside it.")).toBeVisible();
  },
});

export const APageUnderWay = meta.story({
  ...appAt(`/pages/${beds.id}`),
  play: async (play) => {
    const dialog = await open(play, "Export “Beds”");
    await play.userEvent.click(dialog.getByRole("button", { name: "Choose a folder…" }));
    await dialogNamed("Exporting “Beds”");
    await expect(asked).toHaveBeenCalledWith({
      of: { kind: "page", id: beds.id },
      as: "loom",
      folder,
    });
  },
});

/** The Project's "…". Leaving the folder picker changes nothing, and Cancel goes back to the "…". */
export const AProject = meta.story({
  play: async (play) => {
    const dialog = await open(play);
    await expect(dialog.getByText("3 Pages.")).toBeVisible();
    await expect(dialog.getByRole("radio", { name: "To import into Loom" })).toBeChecked();
    await expect(
      dialog.getByText("No Versions, no chats, no code, and nothing from the Trash"),
    ).toBeVisible();
    picked.mockResolvedValue(null);
    await play.userEvent.click(dialog.getByRole("button", { name: "Choose a folder…" }));
    await waitFor(() => expect(picked).toHaveBeenCalledOnce());
    await expect(asked).not.toHaveBeenCalled();
    await play.userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    const more = await cornerMore(play.canvas);
    await waitFor(() => expect(more).toHaveFocus());
    await open(play);
  },
});

/** As files for any other program, which Loom can't import. */
export const ToReadWithoutLoom = meta.story({
  play: async (play) => {
    const dialog = await open(play);
    await toRead(play, dialog);
    await expect(
      dialog.getByText(
        "No chats, no code, no Templates, no notes on what Workspaces changed, and nothing from the Trash",
      ),
    ).toBeVisible();
  },
});

export const ToReadUnderWay = meta.story({
  play: async (play) => {
    await start(play, "markdown");
    await expect(asked).toHaveBeenCalledWith({ of: garden, as: "markdown", folder });
  },
});

/** Without Pages there is nothing to export, and the menu says so. */
export const AProjectWithoutPages = meta.story({
  ...appAt("/projects/docs"),
  play: async (play) => {
    const menu = await openMenu(play);
    const item = menu.getByRole("menuitem", { name: /^Export…/ });
    await expect(item).toHaveAttribute("aria-disabled", "true");
    await expect(item).toHaveTextContent("It has no Pages.");
  },
});

/** Settings has it for all Pages. */
export const Everything = meta.story({
  ...appAt("/settings#export"),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Export everything…" }));
    const dialog = await dialogNamed("Export everything");
    await userEvent.click(dialog.getByRole("button", { name: "Choose a folder…" }));
    await dialogNamed("Exporting everything");
    await expect(asked).toHaveBeenCalledWith({ of: { kind: "everything" }, as: "loom", folder });
    says({ ...done, name: "Loom", folder: `${folder}\\Loom.loom` });
    await userEvent.click(
      (await dialogNamed("Exported everything")).getByRole("button", { name: "Done" }),
    );
    const button = canvas.getByRole("button", { name: "Export everything…" });
    await waitFor(() => expect(button).toHaveFocus());
  },
});

const german = { language: "de-DE" };

/** The same in German, up to where it lies. */
export const InGerman = meta.story({
  ...appAt("/settings#export"),
  globals: german,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Alles exportieren …" }));
    const dialog = await dialogNamed("Alles exportieren");
    await userEvent.click(dialog.getByRole("button", { name: "Ordner wählen …" }));
    await dialogNamed("Alles wird exportiert");
    says({
      ...done,
      name: "Loom",
      folder: `${folder}\\Loom.loom`,
      unread: ["Beds", "Paths", "Soil", "Wood", "Tools"],
    });
    const ended = await dialogNamed("Alles exportiert");
    await expect(ended.getByRole("status")).toHaveTextContent(
      `340 Seiten, 1,2 GB, in ${folder}\\Loom.loom`,
    );
    await expect(
      ended.getByText(
        /^Der Text von „Beds“, „Paths“, „Soil“ und 2 weiteren Seiten fehlt: Dieses Loom kann ihn/,
      ),
    ).toBeVisible();
  },
});

/** Its longer words on a phone. */
export const InGermanOnAPhone = meta.story({
  ...appAt("/settings#export"),
  globals: { ...phone, ...german },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Alles exportieren …" }));
    const dialog = await dialogNamed("Alles exportieren");
    await expect(dialog.getByRole("button", { name: "Abbrechen" })).toBeVisible();
  },
});

/** Loom has no Pages yet. */
export const NothingToExport = meta.story({
  ...appAt("/settings#export"),
  beforeEach: seeded((queryClient: QueryClient) => {
    queryClient.setQueryData(pagesQuery.queryKey, []);
  }),
  play: async ({ canvas }) => {
    // The address does so in the app: a story's has no "#export".
    (await canvas.findByRole("region", { name: "Export and import" })).scrollIntoView();
    await expect(canvas.getByRole("button", { name: "Export everything…" })).toBeDisabled();
    await expect(canvas.getByText("There are no Pages yet.")).toBeVisible();
  },
});

const saved = fn();
const inABrowser = () => {
  host.has = () => false;
  saved.mockReset();
  // No server is here to fetch the file from.
  const fetched = (event: MouseEvent) => {
    const link = (event.target as Element).closest("a[download]");
    if (!link) return;
    event.preventDefault();
    saved(link.getAttribute("href"), link.getAttribute("download"));
  };
  document.addEventListener("click", fetched);
  return () => document.removeEventListener("click", fetched);
};

/** A browser has no folders to pick: it saves one file. */
export const InABrowser = meta.story({
  beforeEach: inABrowser,
  play: async (play) => {
    const dialog = await open(play);
    await expect(dialog.getByRole("button", { name: "Save the Loom file" })).toBeVisible();
  },
});

/** Markdown files are one zip file there. */
export const ToReadInABrowser = meta.story({
  beforeEach: inABrowser,
  play: async (play) => {
    const dialog = await open(play);
    await toRead(play, dialog);
    await expect(dialog.getByText("Your browser saves it all as one zip file.")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Save the zip file" })).toBeVisible();
  },
});

export const ToReadSavedInABrowser = meta.story({
  beforeEach: inABrowser,
  play: async (play) => {
    const dialog = await open(play);
    await toRead(play, dialog);
    await play.userEvent.click(dialog.getByRole("button", { name: "Save the zip file" }));
    await dialogNamed("Exporting Garden");
    await expect(saved).toHaveBeenCalledWith(`/exports/${running.id}`, "Garden.zip");
  },
});

/** Its download starts by itself, and what the browser has of a stopped one is no whole file. */
export const StoppedInABrowser = meta.story({
  beforeEach: inABrowser,
  play: async (play) => {
    const dialog = await open(play);
    await play.userEvent.click(dialog.getByRole("button", { name: "Save the Loom file" }));
    const under = await dialogNamed("Exporting Garden");
    await expect(asked).toHaveBeenCalledWith({ of: garden, as: "loom" });
    await expect(saved).toHaveBeenCalledWith(`/exports/${running.id}`, "Garden.loom");
    says(halfway);
    await play.userEvent.click(under.getByRole("button", { name: "Stop" }));
    const stopped = await dialogNamed("Stopped exporting Garden");
    await expect(stopped.getByRole("status")).toHaveTextContent(
      "What your browser has of Garden.loom doesn't open.",
    );
  },
});

/** Saved, on a phone. */
export const DoneOnAPhone = meta.story({
  beforeEach: inABrowser,
  globals: phone,
  play: async (play) => {
    const dialog = await open(play);
    await play.userEvent.click(dialog.getByRole("button", { name: "Save the Loom file" }));
    await dialogNamed("Exporting Garden");
    says({ ...done, folder: null });
    const ended = await dialogNamed("Exported Garden");
    await expect(ended.getByRole("status")).toHaveTextContent(
      "340 Pages, 1,2 GB, in Garden.loom, among your downloads",
    );
  },
});

/** How far it is. The keyboard stays in the dialog. */
export const UnderWay = meta.story({
  play: async (play) => {
    const dialog = await start(play);
    says(halfway);
    await expect(await dialog.findByText("128 of 340 Pages, 479,7 MB")).toBeVisible();
    const bar = dialog.getByRole("progressbar", { name: "Exporting Garden" });
    await expect(bar).toHaveAttribute("aria-valuenow", "128");
    await expect(dialog.getByRole("button", { name: "Stop" })).toBeEnabled();
    await waitFor(() => expect(footerClose(dialog)).toHaveFocus());
  },
});

export const UnderWayOnAPhone = meta.story({
  globals: phone,
  beforeEach: inABrowser,
  play: async (play) => {
    const dialog = await open(play);
    await play.userEvent.click(dialog.getByRole("button", { name: "Save the Loom file" }));
    await dialogNamed("Exporting Garden");
    says(halfway);
    await expect(await body().findByText("128 of 340 Pages, 479,7 MB")).toBeVisible();
  },
});

/** Another window began one: it shows first, whatever was asked for here. */
export const AnotherOneIsUnderWay = meta.story({
  beforeEach: server({
    now: { ...running, ...halfway, of: { kind: "everything" }, name: "Loom" },
  }),
  play: async (play) => {
    await play.userEvent.click((await openMenu(play)).getByRole("menuitem", { name: "Export…" }));
    const dialog = await dialogNamed("Exporting everything");
    await expect(dialog.getByText("128 of 340 Pages, 479,7 MB")).toBeVisible();
  },
});

/** All of it is there, and where. */
export const Done = meta.story({
  play: async (play) => {
    await start(play);
    says(done);
    const dialog = await dialogNamed("Exported Garden");
    await expect(dialog.getByRole("status")).toHaveTextContent(
      `340 Pages, 1,2 GB, in ${folder}\\Garden.loom`,
    );
    await waitFor(() => expect(dialog.getByRole("button", { name: "Done" })).toHaveFocus());
  },
});

/** Loom didn't have all pictures any more. */
export const DoneWithSomeMissing = meta.story({
  play: async (play) => {
    await start(play);
    says({ ...done, missing: 3 });
    const dialog = await dialogNamed("Exported Garden");
    await expect(dialog.getByText(/^3 pictures and files are missing from Loom\./)).toBeVisible();
  },
});

/** Loom couldn't read what some Pages say. All others are there, and theirs are named. */
export const DoneWithoutTheTextOfSomePages = meta.story({
  play: async (play) => {
    await start(play, "markdown");
    const unread = ["Beds", "Paths", "What the frost took in the winter before last", "Soil"];
    says({ ...done, unread: unread.slice(0, 1) });
    const dialog = await dialogNamed("Exported Garden");
    await expect(
      dialog.getByText(
        "The text of “Beds” is missing: this Loom can't read it. The Pages say so in their place.",
      ),
    ).toBeVisible();
    says({ ...done, unread: [...unread, "Wood"], missing: 1 });
    await expect(
      await dialog.findByText(
        /^A picture or file is missing from Loom\. The text of “Beds”, “Paths”, “What .* last” and 2 more Pages is missing: this Loom can't read it\. The Pages/,
      ),
    ).toBeVisible();
  },
});

/** The same, said in a line as the dialog was closed. */
export const DoneWithoutTheTextOfAPageWhileClosed = meta.story({
  play: async (play) => {
    const under = await start(play);
    await play.userEvent.click(footerClose(under));
    await waitFor(() => expect(body().queryByRole("dialog")).toBeNull());
    says(halfway);
    says({ ...done, unread: ["Beds"] });
    const line = await body().findByText("The text of “Beds” is missing: this Loom can't read it.");
    await waitFor(() => expect(line).toBeVisible());
  },
});

/** It ended with the dialog closed: a line says so, and what is missing. */
export const DoneWhileClosed = meta.story({
  play: async (play) => {
    const under = await start(play);
    await play.userEvent.click(footerClose(under));
    await waitFor(() => expect(body().queryByRole("dialog")).toBeNull());
    says(halfway);
    says({ ...done, missing: 3 });
    const line = await body().findByText("Exported Garden");
    await waitFor(() => expect(line).toBeVisible());
    await expect(body().getByText(`${folder}\\Garden.loom`)).toBeVisible();
    await expect(body().getByText("3 pictures and files are missing from Loom.")).toBeVisible();
  },
});

/** So does one that failed, until the person closes it. */
export const FailedWhileClosed = meta.story({
  play: async (play) => {
    const under = await start(play);
    await play.userEvent.click(footerClose(under));
    await waitFor(() => expect(body().queryByRole("dialog")).toBeNull());
    says({ ...halfway, state: "failed", why: "The disk is full." });
    const line = await body().findByText("Couldn't export Garden");
    await waitFor(() => expect(line).toBeVisible());
    await expect(body().getByText("The disk is full.")).toBeVisible();
  },
});

/** The person stopped it. Start again asks where once more. */
export const Stopped = meta.story({
  play: async (play) => {
    const under = await start(play);
    says(halfway);
    await play.userEvent.click(under.getByRole("button", { name: "Stop" }));
    const dialog = await dialogNamed("Stopped exporting Garden");
    await expect(dialog.getByRole("status")).toHaveTextContent(
      "Nothing of it is left in the folder.",
    );
    await play.userEvent.click(dialog.getByRole("button", { name: "Start again" }));
    await play.userEvent.click(
      (await dialogNamed("Export Garden")).getByRole("button", { name: "Choose a folder…" }),
    );
    await play.userEvent.click(
      (await dialogNamed("Exporting Garden")).getByRole("button", { name: "Stop" }),
    );
    await dialogNamed("Stopped exporting Garden");
  },
});

/** It failed: why, and that nothing half is left. */
export const Failed = meta.story({
  play: async (play) => {
    await start(play);
    says({ ...halfway, state: "failed", why: "The disk is full." });
    const dialog = await dialogNamed("Couldn't export Garden");
    await expect(dialog.getByRole("alert")).toHaveTextContent(
      "The disk is full. Nothing of it is left in the folder.",
    );
  },
});

/** What was written couldn't be removed either. */
export const FailedWithSomethingLeft = meta.story({
  play: async (play) => {
    await start(play);
    const left = { folder: `${folder}\\Garden (unfinished).loom`, seen: true };
    says({ ...halfway, state: "failed", why: "Loom isn't allowed to write there.", left });
    const dialog = await dialogNamed("Couldn't export Garden");
    await expect(dialog.getByRole("alert")).toHaveTextContent(
      `Loom isn't allowed to write there. What was written so far couldn't be removed. It is in ${left.folder}`,
    );
  },
});

/** The drive was pulled out: nobody knows what is on it. */
export const FailedAndOutOfReach = meta.story({
  play: async (play) => {
    await start(play);
    const left = { folder: `${folder}\\Garden (unfinished).loom`, seen: false };
    says({ ...halfway, state: "failed", why: "The folder isn't there.", left });
    const dialog = await dialogNamed("Couldn't export Garden");
    await expect(dialog.getByRole("alert")).toHaveTextContent(
      `The folder isn't there. If ${left.folder} is left, you can delete it.`,
    );
  },
});

/** The browser asked the person where to save it, say, and they never answered. */
export const FailedInABrowser = meta.story({
  beforeEach: inABrowser,
  play: async (play) => {
    const dialog = await open(play);
    await play.userEvent.click(dialog.getByRole("button", { name: "Save the Loom file" }));
    await dialogNamed("Exporting Garden");
    says({ state: "failed", why: "Your browser never fetched the file." });
    const ended = await dialogNamed("Couldn't export Garden");
    await expect(ended.getByRole("alert").textContent.trim()).toBe(
      "Your browser never fetched the file.",
    );
  },
});

/** The download broke off: the browser may keep the part it has. */
export const CutOffInABrowser = meta.story({
  beforeEach: inABrowser,
  play: async (play) => {
    const dialog = await open(play);
    await play.userEvent.click(dialog.getByRole("button", { name: "Save the Loom file" }));
    await dialogNamed("Exporting Garden");
    says({ ...halfway, state: "failed", why: "The download was cut off." });
    const ended = await dialogNamed("Couldn't export Garden");
    await expect(ended.getByRole("alert")).toHaveTextContent(
      "The download was cut off. What your browser has of Garden.loom doesn't open.",
    );
  },
});

/** Loom was closed and started again meanwhile: it knows of none. */
export const LoomWasClosed = meta.story({
  play: async (play) => {
    await start(play);
    startsAnew();
    const dialog = await dialogNamed("Couldn't export Garden");
    await expect(dialog.getByRole("alert")).toHaveTextContent("Loom was closed meanwhile.");
  },
});

/** A file by its name is there: it stays, and the person picks another name or place. */
export const ThereAlready = meta.story({
  beforeEach: server({ taken: true }),
  play: async (play) => {
    const dialog = await open(play);
    await play.userEvent.click(dialog.getByRole("button", { name: "Choose a folder…" }));
    const there = await dialogNamed("“Garden.loom” is there already");
    await expect(there.getByText(`${folder}\\Garden.loom`)).toBeVisible();
    await expect(there.getByText(/The new file would be “Garden 2.loom”\.$/)).toBeVisible();
    await expect(there.getByRole("button", { name: "Another folder…" })).toBeEnabled();
    await expect(there.getByRole("button", { name: "Export as “Garden 2.loom”" })).toBeEnabled();
  },
});

export const ThereAlreadyOnAPhone = ThereAlready.extend({ globals: phone });

/** A long name is cut short on the button, and whole above it. */
const longName = "Everything we know about the garden, its beds and the fence along it 2.loom";
export const ThereAlreadyWithALongName = meta.story({
  beforeEach: server({ taken: true, free: longName }),
  play: async (play) => {
    const dialog = await open(play);
    await play.userEvent.click(dialog.getByRole("button", { name: "Choose a folder…" }));
    const there = await dialogNamed("“Garden.loom” is there already");
    await expect(there.getByText(/The new file would be/)).toHaveTextContent(longName);
    const box = document.querySelector("[role=dialog]")!;
    const button = there.getByRole("button", { name: `Export as “${longName}”` });
    await expect(button.getBoundingClientRect().right).toBeLessThan(
      box.getBoundingClientRect().right,
    );
  },
});

/** So it is with a folder of Markdown. */
export const AFolderThereAlready = meta.story({
  beforeEach: server({ taken: true, free: "Garden 2" }),
  play: async (play) => {
    const dialog = await open(play);
    await toRead(play, dialog);
    await play.userEvent.click(dialog.getByRole("button", { name: "Choose a folder…" }));
    const there = await dialogNamed("“Garden” is there already");
    await expect(there.getByText(/The new folder would be “Garden 2”\.$/)).toBeVisible();
  },
});

/** The next free name it is. */
export const UnderAnotherName = meta.story({
  beforeEach: server({ taken: true }),
  play: async (play) => {
    const dialog = await open(play);
    await play.userEvent.click(dialog.getByRole("button", { name: "Choose a folder…" }));
    const there = await dialogNamed("“Garden.loom” is there already");
    await play.userEvent.click(there.getByRole("button", { name: "Export as “Garden 2.loom”" }));
    await dialogNamed("Exporting Garden");
    await expect(asked).toHaveBeenLastCalledWith({ of: garden, as: "loom", folder, anyName: true });
  },
});

/** The server refuses the folder, with why. */
export const Refused = meta.story({
  beforeEach: seeded((queryClient: QueryClient) =>
    queryClient.setMutationDefaults(orpc.export.start.mutationKey(), {
      mutationFn: async () => {
        throw new Error("That is Loom's own folder. Pick another one.");
      },
    }),
  ),
  play: async (play) => {
    const dialog = await open(play);
    await play.userEvent.click(dialog.getByRole("button", { name: "Choose a folder…" }));
    await expect(await dialog.findByRole("alert")).toHaveTextContent(
      "That is Loom's own folder. Pick another one.",
    );
  },
});
