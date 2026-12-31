// Search: everything in Loom by name and by text, in one list, the best match
// first. What matches is said in search-match.ts, the order in search-order.ts.
// Files and commands aren't the server's to find: a window adds them.

import { z } from "zod";
import { attachmentId } from "./attachment.ts";
import { defineContract, procedure } from "./procedure.ts";
import { projectId } from "./project.ts";

/** What Search can be narrowed to, all of it at once. */
export const searchNarrowing = z.object({
  /** What is in this Project, and the Project itself. */
  projectId: projectId.optional(),
  /** "chat" takes a Workspace too, as that stands for its current chat. */
  kind: z.enum(["page", "chat", "workspace"]).optional(),
  /** What was changed at this moment or after it. A Project has no such moment. */
  changedSince: z.int().nonnegative().optional(),
});
export type SearchNarrowing = z.infer<typeof searchNarrowing>;

export const searchInput = z.object({
  /** As typed. Without words, all that `only` leaves is found, what was changed last first. */
  text: z.string().max(500),
  /** The Project the person is in: its matches come before their equals. */
  projectId: projectId.nullable(),
  /** What this device opened last, the newest first, each as `<kind>:<id>`. */
  recent: z.array(z.string().max(100)).max(50),
  only: searchNarrowing.default({}),
  /** How many of the results the window has already. */
  after: z.int().nonnegative().default(0),
});
export type SearchInput = z.input<typeof searchInput>;

/** How many results come at once. */
export const resultsAtOnce = 20;

/** A thing Search found. Its name, its icon and where it is, a window knows from its lists. */
export const searchResult = z.object({
  /** A Workspace stands for its current chat too. */
  kind: z.enum(["project", "workspace", "page", "chat"]),
  id: z.string(),
  /** What matched: its name, its name but for a slip, or its text. */
  by: z.enum(["name", "typo", "text"]),
  /** For a match in the text, the words around it. */
  passage: z.string().nullable(),
  /** The PDF of the Page that the passage is in; absent when the Page itself says it. */
  file: z.object({ id: attachmentId, name: z.string() }).optional(),
  /** Its Workspace is closed. */
  closed: z.boolean(),
});
export type SearchResult = z.infer<typeof searchResult>;

export const searchResults = z.object({
  results: z.array(searchResult),
  /** Whether there are any after these. */
  more: z.boolean(),
  /** The entries of the Trash that hold a match, each by its id. */
  inTrash: z.array(z.string()),
});
export type SearchResults = z.infer<typeof searchResults>;

export const searchContract = defineContract({
  /** What holds every word of the text, best first. Commands' output isn't looked through. */
  find: procedure({ permission: "read", callers: ["person"] })
    .input(searchInput)
    .output(searchResults),
});
