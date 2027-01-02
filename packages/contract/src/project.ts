// Projects: what the person works on, each with at most one git repository,
// which can be added later.

import { z } from "zod";
import { liveListOutput } from "./live-list.ts";
import { defineContract, procedure } from "./procedure.ts";

export const projectId = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);

export const project = z.object({
  /** Stable, readable, unique: the URL names a Project by it. */
  id: projectId,
  /** What the person calls it. */
  name: z.string().min(1),
  /** The repository's top-level folder, as the server's OS writes it; null without one. */
  path: z.string().min(1).nullable(),
  /**
   * The branch new Workspaces start from and land back onto: until the person
   * picks another, origin's default, else the branch checked out when added.
   * Null without a repository, and only then.
   */
  baseBranch: z.string().min(1).nullable(),
  /** Milliseconds since the epoch. */
  addedAt: z.int().nonnegative(),
  /** Runs once in each new Worktree, before its first Session. */
  setupCommand: z.string().nullable(),
  /** Says whether a Worktree's change is fit to land. */
  checkCommand: z.string().nullable(),
  /** What Claude keeps to in every chat here, in the person's words. */
  instructions: z.string().nullable(),
});
export type Project = z.infer<typeof project>;

/** A Project with a git repository: it has code, a Main checkout and Workspaces. */
export type ProjectWithRepository = Project & { path: string; baseBranch: string };

export function hasRepository(candidate: Project): candidate is ProjectWithRepository {
  return candidate.path !== null;
}

export const projectName = z.string().trim().min(1).max(200);
/** An absolute path to the repository or any folder inside it. */
const repositoryPath = z.string().trim().min(1);

export const projectAddInput = z
  .object({
    /** Without one, the repository folder's name. */
    name: projectName.optional(),
    path: repositoryPath.optional(),
  })
  .refine(({ name, path }) => name !== undefined || path !== undefined, {
    error: "Give the Project a name or a folder",
  });
export type ProjectAddInput = z.infer<typeof projectAddInput>;

export const projectAddRepositoryInput = z.object({ id: projectId, path: repositoryPath });

/** A command as the person typed it; blank means none. */
const projectCommand = z
  .string()
  .max(4000)
  .transform((text) => text.trim() || null)
  .nullable();

/** How long a Project's instructions can be: they go along with every message. */
export const maxInstructions = 10_000;

export const projectUpdateInput = z.object({
  id: projectId,
  name: projectName.optional(),
  /** A branch the repository has, here or on origin; Workspaces already open keep theirs. */
  baseBranch: z.string().trim().min(1).optional(),
  setupCommand: projectCommand.optional(),
  checkCommand: projectCommand.optional(),
  /** Blank means none. */
  instructions: z
    .string()
    .max(maxInstructions)
    .transform((text) => text.trim() || null)
    .nullable()
    .optional(),
});
export type ProjectUpdateInput = z.infer<typeof projectUpdateInput>;

export const projectRemoveInput = z.object({ id: projectId });

export const projectContract = defineContract({
  /** Every Project but those in the Trash, kept live. */
  list: procedure({ permission: "read", callers: ["person", "agent"] }).output(
    liveListOutput(project),
  ),
  /** Makes a Project: with a name alone, or with the repository that contains `path`. */
  add: procedure({ permission: "admin", callers: ["person"] })
    .input(projectAddInput)
    .output(project),
  /** Gives a Project that has none the repository that contains `path`. */
  addRepository: procedure({ permission: "admin", callers: ["person"] })
    .input(projectAddRepositoryInput)
    .output(project),
  /** Changes a Project's settings: the fields given, the rest stay. */
  update: procedure({ permission: "admin", callers: ["person"] })
    .input(projectUpdateInput)
    .output(project),
  /**
   * Puts a Project into the Trash, with its Pages and chats (`trash.restore`
   * takes it out). Its files stay where they are.
   */
  remove: procedure({ permission: "admin", callers: ["person"] })
    .input(projectRemoveInput)
    .output(z.object({ id: projectId })),
});
