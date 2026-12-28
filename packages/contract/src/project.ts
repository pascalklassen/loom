// Projects: git repositories Loom works in.

import { z } from "zod";
import { liveListOutput } from "./live-list.ts";
import { defineContract, procedure } from "./procedure.ts";

export const projectId = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);

export const project = z.object({
  /** Stable, readable, unique: the URL names a Project by it. */
  id: projectId,
  /** What the person calls it; the repository folder's name until they change it. */
  name: z.string().min(1),
  /** The repository's top-level folder, as the server's OS writes it. */
  path: z.string().min(1),
  /**
   * The branch new Workspaces start from and land back onto: until the person
   * picks another, origin's default, else the branch checked out when added.
   */
  baseBranch: z.string().min(1),
  /** Milliseconds since the epoch. */
  addedAt: z.int().nonnegative(),
  /** Runs once in each new Worktree, before its first Session. */
  setupCommand: z.string().nullable(),
  /** Says whether a Worktree's change is fit to land. */
  checkCommand: z.string().nullable(),
});
export type Project = z.infer<typeof project>;

export const projectAddInput = z.object({
  /** An absolute path to the repository or any folder inside it. */
  path: z.string().trim().min(1),
});

/** A command as the person typed it; blank means none. */
const projectCommand = z
  .string()
  .max(4000)
  .transform((text) => text.trim() || null)
  .nullable();

export const projectUpdateInput = z.object({
  id: projectId,
  name: z.string().trim().min(1).max(200).optional(),
  /** A branch the repository has, here or on origin; Workspaces already open keep theirs. */
  baseBranch: z.string().trim().min(1).optional(),
  setupCommand: projectCommand.optional(),
  checkCommand: projectCommand.optional(),
});
export type ProjectUpdateInput = z.infer<typeof projectUpdateInput>;

export const projectRemoveInput = z.object({ id: projectId });

export const projectContract = defineContract({
  /** Every Project, kept live. */
  list: procedure({ permission: "read", callers: ["person", "agent"] }).output(
    liveListOutput(project),
  ),
  /** Adds the repository that contains `path`. */
  add: procedure({ permission: "admin", callers: ["person"] })
    .input(projectAddInput)
    .output(project),
  /** Changes a Project's settings: the fields given, the rest stay. */
  update: procedure({ permission: "admin", callers: ["person"] })
    .input(projectUpdateInput)
    .output(project),
  /** Forgets a Project. Its files stay where they are. */
  remove: procedure({ permission: "admin", callers: ["person"] })
    .input(projectRemoveInput)
    .output(z.object({ id: projectId })),
});
