import type { BackupStatus, DatabaseTrouble, RestoredBackup } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, screen, waitFor, within } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { sampleBackups, sampleKeptBackups } from "../../.storybook/story-data.ts";
import { orpc } from "../rpc/client.ts";
import { backupsQuery } from "./backups-query.ts";
import { RestoreGate } from "./restore-gate.tsx";

// What fills the window instead of Loom: while it goes back to a backup, once it
// has, and while it has no database.

const anotherLoom = fn();
const restoreAsked = fn();
const emptyAsked = fn();

const meta = preview.meta({
  component: RestoreGate,
  parameters: { layout: "fullscreen" },
  args: { onAnotherLoom: anotherLoom, children: <p className="p-4 text-row">All of Loom</p> },
});

/** The server says `status`, and answers what the page asks for. */
const having = (status: Partial<BackupStatus>) =>
  seeded((queryClient: QueryClient) => {
    for (const asked of [anotherLoom, restoreAsked, emptyAsked]) asked.mockReset();
    const now: BackupStatus = { ...sampleBackups, ...status };
    queryClient.setQueryData(backupsQuery.queryKey, now);
    queryClient.setMutationDefaults(orpc.backup.restore.mutationKey(), {
      mutationFn: async (input: unknown) => {
        restoreAsked(input);
        return { ...now, doing: "restoring" };
      },
    });
    queryClient.setMutationDefaults(orpc.backup.startEmpty.mutationKey(), {
      mutationFn: async () => {
        emptyAsked();
        return { ...now, doing: "restoring" };
      },
    });
    queryClient.setMutationDefaults(orpc.backup.dismissRestored.mutationKey(), {
      mutationFn: async () => ({ ...now, restored: null }),
    });
    queryClient.setMutationDefaults(orpc.backup.look.mutationKey(), {
      mutationFn: async (input: unknown) => {
        const { folder } = input as { folder: string };
        if (folder.includes("nowhere")) throw new Error(`There's no folder at ${folder}`);
        const backups = sampleKeptBackups
          .slice(1, 4)
          .map(({ name, madeAt, size }) => ({ name, madeAt, size }));
        return { folder, backups: folder.includes("empty") ? [] : backups };
      },
    });
  });

const at = (day: number) => new Date(2026, 11, day, 8, 15).getTime();
const fine: RestoredBackup = { madeAt: at(9), closed: 0, worktrees: [], damagedFile: null };
const file = "C:\\Users\\Ada\\AppData\\Roaming\\Loom\\loom.db";
const damaged: DatabaseTrouble = {
  kind: "damaged",
  file,
  why: "Database disk image is malformed.",
  offer: { name: sampleKeptBackups[1]!.name, madeAt: at(14), size: sampleKeptBackups[1]!.size },
  noOffer: null,
};
const noneOpens: DatabaseTrouble = {
  ...damaged,
  offer: null,
  noOffer: "None of Loom's backups opens.",
};
const heading = (name: string | RegExp) => screen.findByRole("heading", { level: 1, name });

/** Loom goes back to a backup, whoever asked for it: every window says so. */
export const Restoring = meta.story({
  beforeEach: having({ doing: "restoring" }),
  play: async ({ canvas }) => {
    await expect(await heading("Going back to the backup")).toBeVisible();
    await expect(canvas.getByRole("status")).toHaveTextContent(/stops Claude/);
    await expect(canvas.queryByText("All of Loom")).toBeNull();
  },
});

/** Loom is back, as it was then: the page loads anew, since what it knew is of another time. */
export const ComingBack = meta.story({
  beforeEach: having({ doing: "restoring" }),
  play: async ({ loaded }) => {
    await expect(anotherLoom).not.toHaveBeenCalled();
    (loaded.queryClient as QueryClient).setQueryData(backupsQuery.queryKey, {
      ...sampleBackups,
      restoredAt: Date.now(),
      restored: fine,
    });
    await waitFor(() => expect(anotherLoom).toHaveBeenCalledOnce());
    await expect(await heading("Going back to the backup")).toBeVisible();
  },
});

/** Done, with a closed Workspace and two Worktrees the backup doesn't know. */
export const Restored = meta.story({
  beforeEach: having({
    restoredAt: Date.now(),
    restored: {
      ...fine,
      closed: 1,
      worktrees: [
        {
          path: "C:\\Users\\Ada\\loom\\worktrees\\loom\\rename-the-chat-page",
          branch: "ada/rename-the-chat-page",
        },
        {
          path: "C:\\Users\\Ada\\loom\\worktrees\\docs\\explain-backups",
          branch: "ada/explain-backups",
        },
      ],
    },
  }),
  play: async ({ canvas }) => {
    await expect(await heading(/^Loom is as it was .*9.*, /)).toBeVisible();
    await expect(canvas.getByText(/^1 Workspace shows as closed now/)).toBeVisible();
    const list = canvas.getByRole("list", { name: "Worktrees the backup doesn't know" });
    await expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    await expect(within(list).getByText("ada/explain-backups")).toBeVisible();
  },
});

/** Once it is read, Loom opens, and doesn't list them again. */
export const OpeningLoomAgain = meta.story({
  beforeEach: Restored.input.beforeEach!,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Open Loom" }));
    await expect(await canvas.findByText("All of Loom")).toBeVisible();
    await expect(anotherLoom).not.toHaveBeenCalled();
  },
});

/** Done, and all is as it was. */
export const RestoredWithNothingToSay = meta.story({
  beforeEach: having({ restoredAt: Date.now(), restored: fine }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: "Open Loom" })).toBeVisible();
    await expect(canvas.queryByRole("list")).toBeNull();
  },
});

/** Done after a damaged database: where that is kept. */
export const RestoredFromDamage = meta.story({
  beforeEach: having({
    restoredAt: Date.now(),
    restored: { ...fine, damagedFile: `${file}.damaged-2026-12-15T11-58-20Z` },
  }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/^The damaged database is kept as/)).toBeVisible();
  },
});

/** The database is damaged: what is wrong, and the newest backup that opens. */
export const ADamagedDatabase = meta.story({
  beforeEach: having({ trouble: damaged }),
  play: async ({ canvas }) => {
    await expect(await heading("Loom's database is damaged")).toBeVisible();
    await expect(canvas.getByText(file)).toBeVisible();
    await expect(canvas.getByText(/^Yesterday, /)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: /empty Loom/ })).toBeNull();
  },
});

/** One press restores the backup it offers. */
export const RestoringTheOffer = meta.story({
  beforeEach: having({ trouble: damaged }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Restore this backup" }));
    await expect(await heading("Going back to the backup")).toBeVisible();
    await expect(restoreAsked).toHaveBeenCalledOnce();
    await expect(restoreAsked).toHaveBeenCalledWith({ name: damaged.offer!.name });
  },
});

/** The database isn't there, although there are backups. */
export const AMissingDatabase = meta.story({
  beforeEach: having({ trouble: { ...damaged, kind: "missing", why: null } }),
  play: async ({ canvas }) => {
    await expect(await heading("Loom's database is gone")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Restore this backup" })).toBeEnabled();
  },
});

/** No backup opens: one from another folder, or an empty Loom, but only if asked for. */
export const NoBackupThatOpens = meta.story({
  beforeEach: having({ trouble: noneOpens }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("None of Loom's backups opens.")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Restore this backup" })).toBeNull();
    await expect(emptyAsked).not.toHaveBeenCalled();
  },
});

/** The person asks for an empty Loom. */
export const StartingEmpty = meta.story({
  beforeEach: having({ trouble: noneOpens }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Start with an empty Loom" }));
    await waitFor(() => expect(emptyAsked).toHaveBeenCalledOnce());
  },
});

/** From another folder: first the folder, then its backups. */
export const FromAnotherFolder = meta.story({
  beforeEach: having({ trouble: noneOpens }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Restore from a folder" }));
    const dialog = within(await screen.findByRole("dialog"));
    // The folder Loom knows is there already.
    await expect(dialog.getByRole("textbox", { name: "Folder with backups" })).toHaveValue(
      sampleBackups.secondCopy!.folder,
    );
    await userEvent.click(dialog.getByRole("button", { name: "Look for backups" }));
    await expect(await dialog.findByRole("list", { name: "Backups" })).toBeVisible();
  },
});

/** Folders that aren't there or hold none, then one that does, and the question. */
export const RestoringFromAnotherFolder = meta.story({
  beforeEach: having({ trouble: noneOpens }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Restore from a folder" }));
    const dialog = within(await screen.findByRole("dialog"));
    const field = dialog.getByRole("textbox", { name: "Folder with backups" });
    await userEvent.clear(field);
    await userEvent.type(field, "F:\\nowhere{Enter}");
    await expect(await dialog.findByRole("alert")).toHaveTextContent(
      "There's no folder at F:\\nowhere",
    );
    await userEvent.clear(field);
    await userEvent.type(field, "F:\\empty{Enter}");
    await expect(await dialog.findByText("There is no backup of Loom in F:\\empty.")).toBeVisible();
    await userEvent.clear(field);
    await userEvent.type(field, "F:\\old computer{Enter}");
    await userEvent.click(
      await dialog.findByRole("button", { name: /^Restore the backup: Yesterday/ }),
    );
    await expect(
      dialog.getByRole("heading", { name: /^Take all of Loom back to yesterday/ }),
    ).toBeVisible();
    await userEvent.click(dialog.getByRole("button", { name: "Restore" }));
    await waitFor(() =>
      expect(restoreAsked).toHaveBeenCalledWith({
        name: sampleKeptBackups[1]!.name,
        folder: "F:\\old computer",
      }),
    );
  },
});

/** The last try failed after Loom had stopped for it. */
export const ATryThatFailed = meta.story({
  beforeEach: having({ trouble: damaged, restoreFailure: "The disk is full." }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("alert")).toHaveTextContent("The disk is full.");
  },
});

const fitsThePhone = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  await screen.findByRole("heading", { level: 1 });
  const page = canvasElement.ownerDocument.documentElement;
  await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
};

/** On a phone, a damaged database: the long path breaks. */
export const DamagedOnAPhone = meta.story({
  beforeEach: having({ trouble: damaged }),
  globals: { viewport: { value: "phone" } },
  play: fitsThePhone,
});

/** On a phone, done, with two Worktrees listed. */
export const RestoredOnAPhone = meta.story({
  beforeEach: Restored.input.beforeEach!,
  globals: { viewport: { value: "phone" } },
  play: fitsThePhone,
});

const germanOnAPhone = { viewport: { value: "phone" }, language: "de-DE" };

/** In German, on a phone: the file stands within the sentence. */
export const DamagedInGerman = meta.story({
  beforeEach: having({ trouble: damaged }),
  globals: germanOnAPhone,
  play: async (context) => {
    await expect(await heading("Looms Datenbank ist beschädigt")).toBeVisible();
    await expect(context.canvas.getByText(/^Loom kann/)).toHaveTextContent(
      `Loom kann ${file} nicht lesen.`,
    );
    await fitsThePhone(context);
  },
});

/** In German, on a phone: done, with a closed Workspace and two Worktrees. */
export const RestoredInGerman = meta.story({
  beforeEach: Restored.input.beforeEach!,
  globals: germanOnAPhone,
  play: async (context) => {
    await expect(await heading(/^Loom ist wieder auf dem Stand von /)).toBeVisible();
    await expect(
      context.canvas.getByText(
        "1 Workspace erscheint jetzt als geschlossen, weil sein Worktree fehlt.",
      ),
    ).toBeVisible();
    await fitsThePhone(context);
  },
});

/** With a database, and nothing to say about a restore, Loom itself shows. */
export const NothingInTheWay = meta.story({
  beforeEach: having({}),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("All of Loom")).toBeVisible();
  },
});
