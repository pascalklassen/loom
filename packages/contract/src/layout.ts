// Workbench layouts (plan step 8.3, docs/decisions/frontend-state.md): the
// server keeps each Workspace's layout, so it follows the person between the
// window and a browser. A layout is dockview's JSON, whose panels carry Loom's
// panel params and never file contents (docs/decisions/ui-and-editor.md, The
// workbench).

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
  // Dockable panels.
  "workspaces",
  "files",
  "changes",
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

export const layoutSaveInput = z.object({
  workspaceId,
  layout: workbenchLayout.refine((layout) => JSON.stringify(layout).length <= maxLayoutBytes, {
    error: "The layout is too large to keep.",
  }),
});

export const layoutContract = defineContract({
  /** A Workspace's stored layout, or null before one is saved. NOT_FOUND for an unknown Workspace. */
  get: procedure({ permission: "read", callers: ["person"] })
    .input(workspaceRef)
    .output(workbenchLayout.nullable()),
  /** Replaces a Workspace's layout whole. The workbench saves it debounced. */
  save: procedure({ permission: "operate", callers: ["person"] })
    .input(layoutSaveInput)
    .output(z.object({ workspaceId })),
});
