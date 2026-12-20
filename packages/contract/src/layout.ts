// Workbench layouts: the server keeps each Workspace's layout, so it follows
// the person between the window and a browser. A layout is dockview's JSON,
// whose panels carry Loom's panel params and never file contents. Named layouts
// are kept beside them, and restore on any Workspace.

import { z } from "zod";
import { defineContract, procedure } from "./procedure.ts";
import { workspaceId, workspaceRef } from "./workspace.ts";

/**
 * What a panel shows. Tabs open in editor groups; dockable panels are tools
 * that sit in an area of their own. A new kind is added here first, then given
 * a component in the web app's panel registry.
 */
export const panelKind = z.enum([
  // Tabs.
  "file",
  "diff",
  "image",
  "markdown",
  "settings",
  "doctor",
  /** A Workspace's whole change against where it forked from its base branch. */
  "compare",
  /** A file's draft against the file on disk, when the disk changed under it. */
  "draft",
  /** A thread: its Session's id is the path, or `new` for one not started yet. */
  "thread",
  /** The place itself: a Workspace's or a Project's own page. */
  "overview",
  // Dockable panels.
  "workspaces",
  "files",
  "changes",
  /** The place's threads, in the left area. */
  "threads",
  /** The phone's threads; the wide workbench opens threads as tabs and drops it from a layout. */
  "agent",
  "inbox",
]);
export type PanelKind = z.infer<typeof panelKind>;

/** A panel's params: what it shows, never what that holds. */
export const panelParams = z.object({
  kind: panelKind,
  /** The file a tab shows, relative to the checkout; absent for places and tools. */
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

export const layoutSaveInput = z.object({ workspaceId, layout: keptLayout });

/** What the person calls a named layout: its key, so saving under a name in use replaces it. */
export const layoutName = z
  .string()
  .trim()
  .min(1, { error: "A layout needs a name." })
  .max(80, { error: "A layout's name is at most 80 characters." });

/** A layout saved under a name, which restores on any Workspace. */
export const namedLayout = z.object({
  name: z.string(),
  layout: workbenchLayout,
  /** When it was last saved, in ms since the epoch. */
  savedAt: z.number(),
});
export type NamedLayout = z.infer<typeof namedLayout>;

export const layoutContract = defineContract({
  /** A Workspace's stored layout, or null before one is saved. NOT_FOUND for an unknown Workspace. */
  get: procedure({ permission: "read", callers: ["person"] })
    .input(workspaceRef)
    .output(workbenchLayout.nullable()),
  /** Replaces a Workspace's layout whole. The workbench saves it debounced. */
  save: procedure({ permission: "operate", callers: ["person"] })
    .input(layoutSaveInput)
    .output(z.object({ workspaceId })),
  /** Every named layout, by name. */
  listNamed: procedure({ permission: "read", callers: ["person"] }).output(z.array(namedLayout)),
  /** Saves a layout under a name; a layout of that name is replaced. */
  saveNamed: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ name: layoutName, layout: keptLayout }))
    .output(z.object({ name: z.string() })),
  /** Deletes a named layout. NOT_FOUND when there is none of that name. */
  deleteNamed: procedure({ permission: "operate", callers: ["person"] })
    .input(z.object({ name: layoutName }))
    .output(z.object({ name: z.string() })),
});
