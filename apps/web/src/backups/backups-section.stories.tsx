import type { BackupStatus } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { sampleBackups } from "../../.storybook/story-data.ts";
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

/** The last one failed: why, and how old the newest one is that worked. */
export const OneThatFailed = meta.story({
  beforeEach: having({ madeAt: Date.now() - 1 * day, failure: "The disk is full." }),
  play: async ({ canvas }) => {
    await expect(canvas.getByText("The last backup failed. The disk is full.")).toBeVisible();
    await expect(canvas.getByText(/^The newest one is from/)).toHaveTextContent("yesterday");
    await expect(canvas.getByRole("button", { name: "Back up now" })).toBeEnabled();
  },
});

/** Answers the calls of a story as the server does. */
const answering = (pick: (folder: string) => BackupStatus) =>
  seeded((queryClient: QueryClient) => {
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

/** On a phone, a late copy: the folder's name breaks, and the button goes below. */
export const OnAPhone = meta.story({
  ...ALateCopy.input,
  globals: { viewport: { value: "phone" } },
  play: async ({ canvasElement }) => {
    const page = canvasElement.ownerDocument.documentElement;
    await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
  },
});
