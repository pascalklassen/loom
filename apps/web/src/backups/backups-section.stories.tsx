import type { BackupStatus } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, waitFor, within } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { sampleBackups, sampleKeptBackups } from "../../.storybook/story-data.ts";
import { host } from "../host.ts";
import { orpc } from "../rpc/client.ts";
import { BackupsSection } from "./backups-section.tsx";
import { backupsQuery } from "./backups-query.ts";

// Settings' Backups in each state the server can report. The Inbox's line about
// a late copy is among the Inbox's stories.

const meta = preview.meta({ component: BackupsSection });

const day = 24 * 60 * 60_000;
const fine = sampleBackups.secondCopy!;

const having = (status: Partial<BackupStatus>) =>
  seeded((queryClient: QueryClient) => {
    queryClient.setQueryData(backupsQuery.queryKey, { ...sampleBackups, ...status });
  });

/** The person hasn't picked a folder: a dead disk would take both. */
export const NoFolderPicked = meta.story({
  beforeEach: having({ secondCopy: null }),
  play: async ({ canvas }) => {
    await expect(canvas.getByText("No second copy")).toBeVisible();
    await expect(canvas.getByText(/^A dead disk would take Loom and its backups\./)).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Choose a folder" })).toBeEnabled();
  },
});

/** One was made and copied this morning. "Back up now" makes another. */
export const EverythingFine = meta.story({
  beforeEach: having({}),
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/^Last backup:/)).toHaveTextContent("Last backup: 3 hours ago");
    await expect(canvas.getByText(/^Last copied:/)).toHaveTextContent("Last copied: 3 hours ago");
    await expect(canvas.getByRole("button", { name: "Back up now" })).toBeEnabled();
  },
});

/** The folder has gone 8 days without a new one. */
export const ALateCopy = meta.story({
  beforeEach: having({
    secondCopy: {
      ...fine,
      copiedAt: Date.now() - 8 * day,
      problem: "The folder isn't there. Is its disk connected?",
      lateDays: 8,
    },
  }),
  play: async ({ canvas }) => {
    await expect(
      canvas.getByText("No new copy for 8 days. The folder isn't there. Is its disk connected?"),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Change folder" })).toBeEnabled();
  },
});

/** The disk was away this morning. That is said here, but isn't late yet. */
export const ACopyThatWaits = meta.story({
  beforeEach: having({
    secondCopy: {
      ...fine,
      copiedAt: Date.now() - 2 * day,
      problem: "The folder isn't there. Is its disk connected?",
    },
  }),
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/^The newest backup isn't there yet\./)).toBeVisible();
  },
});

/** A backup is being made. Until it is there, no second one can be asked for. */
export const BeingMade = meta.story({
  beforeEach: having({ doing: "making" }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Backing up…")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Back up now" })).toBeDisabled();
  },
});

/** The backup is there, and is on its way into the folder. */
export const BeingCopied = meta.story({
  beforeEach: having({ doing: "copying" }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Copying the newest backup…")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Back up now" })).toBeDisabled();
  },
});

/** The last one failed: why, and how old the newest one is that worked. The folder has that one. */
export const OneThatFailed = meta.story({
  beforeEach: [
    having({
      madeAt: Date.now() - 1 * day,
      failure: "The disk is full.",
      secondCopy: { ...fine, copiedAt: Date.now() - 1 * day },
    }),
    seeded((queryClient: QueryClient) => {
      queryClient.setQueryData(orpc.backup.list.queryKey(), {
        backups: sampleKeptBackups.slice(1),
        problem: null,
      });
    }),
  ],
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/^Last copied:/)).toHaveTextContent("Last copied: yesterday");
    await expect(canvas.getByText("The last backup failed. The disk is full.")).toBeVisible();
    await expect(canvas.getByText(/^The newest one is from/)).toHaveTextContent("yesterday");
    await expect(canvas.getByRole("button", { name: "Back up now" })).toBeEnabled();
  },
});

/** Answers the calls of a story as the server does. */
const answering = (pick: (folder: string) => BackupStatus) =>
  seeded((queryClient: QueryClient) => {
    // The list is read again once the folder has its copy; no server is here to answer.
    queryClient.invalidateQueries = async () => {};
    queryClient.setQueryData(backupsQuery.queryKey, { ...sampleBackups, secondCopy: null });
    queryClient.setMutationDefaults(orpc.backup.pickFolder.mutationKey(), {
      mutationFn: async (input: unknown) => pick((input as { folder: string }).folder),
    });
  });

/** In a browser the folder is typed. One that isn't there is refused, with why. */
export const AFolderThatIsNotThere = meta.story({
  beforeEach: answering((folder) => {
    throw new Error(`There's no folder at ${folder}`);
  }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Choose a folder" }));
    const field = canvas.getByRole("textbox", { name: "Folder on the computer Loom runs on" });
    await expect(field).toHaveFocus();
    await expect(getComputedStyle(field).fontFamily).toMatch(/mono/i);
    await userEvent.type(field, "E:\\Backups");
    await userEvent.click(canvas.getByRole("button", { name: "Use it" }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent(
      "There's no folder at E:\\Backups",
    );
    await expect(field).toHaveAttribute("aria-invalid", "true");
  },
});

/** The desktop app has the system's picker: the picked folder has its copy at once. */
export const PickingAFolder = meta.story({
  beforeEach: [
    answering((folder) => ({
      ...sampleBackups,
      secondCopy: { ...fine, folder, copiedAt: Date.now() },
    })),
    () => {
      const { has, pickFolder } = host;
      host.has = (capability) => capability === "folderPicker";
      host.pickFolder = async () => "F:\\Loom backups";
      return () => Object.assign(host, { has, pickFolder });
    },
  ],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Choose a folder" }));
    await expect(await canvas.findByText("F:\\Loom backups")).toBeVisible();
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: "Change folder" })).toHaveFocus(),
    );
  },
});

const rows = (list: HTMLElement) =>
  within(list)
    .getAllByRole("listitem")
    .map((row) => row.textContent);

/** The backups of both places, the newest first, seven before "Show more". */
export const TheList = meta.story({
  beforeEach: having({}),
  play: async ({ canvas, userEvent }) => {
    const list = canvas.getByRole("list", { name: "Backups" });
    await expect(rows(list)).toHaveLength(7);
    await expect(rows(list)[0]).toMatch(/^Today, .*18,2 MB, only beside Loom's dataRestore$/);
    await expect(rows(list)[1]).toMatch(/^Yesterday, .*18,1 MB, in both placesRestore$/);
    await userEvent.click(canvas.getByRole("button", { name: "Show 3 more" }));
    await expect(rows(list)).toHaveLength(sampleKeptBackups.length);
    // The button is gone, and the first one it showed has the focus.
    await expect(
      within(list).getAllByRole("button", { name: /^Restore the backup/ })[7],
    ).toHaveFocus();
    await expect(rows(list).at(-1)).toMatch(/14,0 MB, only in the second folderRestore$/);
  },
});

/** The second folder can't be read: what lies beside the database is there all the same. */
export const TheListWithoutTheFolder = meta.story({
  beforeEach: [
    having({}),
    seeded((queryClient: QueryClient) => {
      queryClient.setQueryData(orpc.backup.list.queryKey(), {
        backups: sampleKeptBackups.slice(0, 1),
        problem: "The folder isn't there. Is its disk connected?",
      });
    }),
  ],
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/^What is in the second folder isn't listed\./)).toBeVisible();
  },
});

/** Before the first backup there is nothing to go back to. */
export const NothingToGoBackTo = meta.story({
  beforeEach: [
    having({ madeAt: null, secondCopy: null }),
    seeded((queryClient: QueryClient) => {
      queryClient.setQueryData(orpc.backup.list.queryKey(), { backups: [], problem: null });
    }),
  ],
  play: async ({ canvas }) => {
    await expect(canvas.getByText("There is none yet.")).toBeVisible();
  },
});

const restored = fn();
/** The server's part of a restore, played by `answer`. */
const restoring = (answer: () => Promise<BackupStatus>) =>
  seeded((queryClient: QueryClient) => {
    restored.mockReset();
    queryClient.setQueryData(backupsQuery.queryKey, sampleBackups);
    queryClient.setMutationDefaults(orpc.backup.restore.mutationKey(), {
      mutationFn: async (input: unknown) => {
        restored(input);
        return answer();
      },
    });
  });
const never = () => new Promise<BackupStatus>(() => {});
const askAboutYesterday = async (
  canvas: ReturnType<typeof within>,
  userEvent: { click: (element: Element) => Promise<void> },
) => {
  await userEvent.click(canvas.getByRole("button", { name: /^Restore the backup: Yesterday/ }));
  return within(await within(document.body).findByRole("dialog"));
};

/** The question before restoring: what goes, and what stays. It opens on the way out. */
export const TheQuestion = meta.story({
  beforeEach: restoring(never),
  play: async ({ canvas, userEvent }) => {
    const dialog = await askAboutYesterday(canvas, userEvent);
    await expect(
      dialog.getByRole("heading", { name: /^Take all of Loom back to yesterday, .+\?$/ }),
    ).toBeVisible();
    await expect(dialog.getByText(/Loom backs up the present first, stops Claude/)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await expect(restored).not.toHaveBeenCalled();
  },
});

/** Leaving it does nothing, and the focus is back on the row. */
export const LeavingTheQuestion = meta.story({
  beforeEach: restoring(never),
  play: async ({ canvas, userEvent }) => {
    const dialog = await askAboutYesterday(canvas, userEvent);
    await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: /^Restore the backup: Yesterday/ })).toHaveFocus(),
    );
    await expect(restored).not.toHaveBeenCalled();
  },
});

/** The answer is yes: the backup is checked, and nothing can be pressed twice. */
export const GettingItReady = meta.story({
  beforeEach: restoring(never),
  play: async ({ canvas, userEvent }) => {
    const dialog = await askAboutYesterday(canvas, userEvent);
    await userEvent.click(dialog.getByRole("button", { name: "Restore" }));
    await expect(await dialog.findByText("Checking the backup…")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Restore" })).toBeDisabled();
    await expect(restored).toHaveBeenCalledOnce();
    await expect(restored).toHaveBeenCalledWith({ name: sampleKeptBackups[1]!.name });
  },
});

/** One from a newer Loom is refused, with why. */
export const FromANewerLoom = meta.story({
  beforeEach: restoring(async () => {
    throw new Error(
      "This backup is from a newer Loom, and this one can't read all of it. Update Loom, then restore it.",
    );
  }),
  play: async ({ canvas, userEvent }) => {
    const dialog = await askAboutYesterday(canvas, userEvent);
    await userEvent.click(dialog.getByRole("button", { name: "Restore" }));
    await expect(await dialog.findByRole("alert")).toHaveTextContent(
      /^This backup is from a newer Loom/,
    );
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeEnabled();
  },
});

/** Loom had stopped for the restore, and the database couldn't be swapped. */
export const ARestoreThatFailed = meta.story({
  beforeEach: having({ restoreFailure: "Loom isn't allowed to write there." }),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent(
      "Loom couldn't go back to the backup, and is as it was. Loom isn't allowed to write there.",
    );
  },
});

/** On a phone, a late copy: the folder's name breaks, and the button goes below. */
export const OnAPhone = meta.story({
  ...ALateCopy.input,
  globals: { viewport: { value: "phone" } },
  play: async ({ canvasElement }) => {
    const page = canvasElement.ownerDocument.documentElement;
    await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
  },
});

const german = { language: "de-DE" };

/** The same in German, up to the question. */
export const InGerman = meta.story({
  beforeEach: having({}),
  globals: german,
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByText(/^Letztes Backup:/)).toHaveTextContent(
      "Letztes Backup: vor 3 Stunden",
    );
    await expect(canvas.getByText(/^Zweite Kopie in/)).toHaveTextContent(
      `Zweite Kopie in ${fine.folder}`,
    );
    const list = canvas.getByRole("list", { name: "Backups" });
    await expect(rows(list)[0]).toMatch(
      /^Heute, .*18,2 MB, nur neben Looms DatenWiederherstellen$/,
    );
    await expect(canvas.getByRole("button", { name: "3 weitere anzeigen" })).toBeVisible();
    await userEvent.click(
      canvas.getByRole("button", { name: /^Backup wiederherstellen: Gestern/ }),
    );
    const dialog = within(await within(document.body).findByRole("dialog"));
    await expect(
      dialog.getByRole("heading", {
        name: /^Loom ganz auf den Stand von gestern, .+ zurückbringen\?$/,
      }),
    ).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Abbrechen" })).toHaveFocus();
  },
});

/** Its longer words on a phone, with a late copy. */
export const InGermanOnAPhone = meta.story({
  ...OnAPhone.input,
  globals: { ...OnAPhone.input.globals, ...german },
});
