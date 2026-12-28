// Workbench layouts: the server keeps one for each checkout's code, a
// Workspace's or a Project's own, so it follows the person between the window
// and a browser. A layout is dockview's JSON, whose panels carry Loom's panel
// params and never file contents.

import { z } from "zod";
import { checkoutRef } from "./files.ts";
import { defineContract, procedure } from "./procedure.ts";

/**
 * What a tab of Code shows. A new kind is added here first, then given a
 * component in the web app's panel registry.
 */
export const panelKind = z.enum([
  "file",
  "diff",
  "image",
  "markdown",
  /** A Workspace's whole change against where it forked from its base branch. */
  "compare",
  /** A file's draft against the file on disk, when the disk changed under it. */
  "draft",
  // Pages of their own now, in Code's right sidebar, or gone
  // (docs/adr/0004-one-page-at-a-time.md). A layout stored before still names
  // them; the web app drops them from it.
  "files",
  "changes",
  "settings",
  "doctor",
  "thread",
  "overview",
  "workspaces",
  "threads",
  "agent",
  "inbox",
]);
export type PanelKind = z.infer<typeof panelKind>;

/** A panel's params: what it shows, never what that holds. */
export const panelParams = z.object({
  kind: panelKind,
  /** The file a tab shows, relative to the checkout; absent for a tab about the whole checkout. */
  path: z.string().min(1).optional(),
  /** A preview tab, which the next preview replaces. */
  preview: z.boolean().optional(),
  pinned: z.boolean().optional(),
  /** A markdown tab's view: rendered (the default) or its source. */
  view: z.enum(["rendered", "source"]).optional(),
  /** An image tab's zoom: fitted to the tab (the default) or a fraction of its actual size. */
  zoom: z.union([z.literal("fit"), z.number().positive().max(64)]).optional(),
});
export type PanelParams = z.infer<typeof panelParams>;

/**
 * dockview's `toJSON()`. Only the panels' params are Loom's; the rest is
 * dockview's own and passes through as it is, so a dockview upgrade that adds
 * a field doesn't need a contract change.
 */
export const dockviewLayout = z.looseObject({
  grid: z.looseObject({
    root: z.unknown(),
    width: z.number(),
    height: z.number(),
    orientation: z.enum(["HORIZONTAL", "VERTICAL"]),
  }),
  panels: z.record(
    z.string(),
    z.looseObject({ id: z.string(), contentComponent: z.string().optional(), params: panelParams }),
  ),
  activeGroup: z.string().optional(),
});

export const workbenchLayout = z.object({ dockview: dockviewLayout });
export type WorkbenchLayout = z.infer<typeof workbenchLayout>;

/** Far above any real layout; it keeps a broken client from filling the database. */
export const maxLayoutBytes = 256 * 1024;

const keptLayout = workbenchLayout.refine(
  (layout) => JSON.stringify(layout).length <= maxLayoutBytes,
  { error: "The layout is too large to keep." },
);

export const layoutSaveInput = z.object({ checkout: checkoutRef, layout: keptLayout });

export const layoutContract = defineContract({
  /** A checkout's stored layout, or null before one is saved. NOT_FOUND for an unknown checkout. */
  get: procedure({ permission: "read", callers: ["person"] })
    .input(z.object({ checkout: checkoutRef }))
    .output(workbenchLayout.nullable()),
  /** Replaces a checkout's layout whole. The workbench saves it debounced. */
  save: procedure({ permission: "operate", callers: ["person"] })
    .input(layoutSaveInput)
    .output(z.object({ checkout: checkoutRef })),
});
