// What "@" offers in a message box: Pages by their names, this Project's before
// others', then a few files of the Project or Workspace, which a chat across all
// Projects has none of. No Workspaces or chats:
// Claude would get little more than their names.

import { matchName, searchWords, type Page } from "@loom/contract";
import { pagesToLink } from "../pages/linked-pages.ts";

export type MentionChoice =
  /** Stands in the sentence, and opens the Page to the chat. */
  | { kind: "page"; id: string; page: Page }
  /** Is attached, as a file is from anywhere else. */
  | { kind: "file"; id: string; path: string };

const mostFiles = 3;

export function mentionChoices(
  { pages, paths }: { pages: readonly Page[]; paths: readonly string[] },
  words: string,
  /** The chat's Project: null across all, where no Project's Pages come first. */
  projectId: string | null | undefined,
): MentionChoice[] {
  return [
    ...pagesToLink(pages, words, { projectId }).map(
      (page) => ({ kind: "page", id: page.id, page }) as const,
    ),
    ...filesNamed(paths, words).map((path) => ({ kind: "file", id: path, path }) as const),
  ];
}

/** By the file's name, or by its path once that is typed; those nearest the top first, and the shortest among them. */
function filesNamed(paths: readonly string[], words: string): string[] {
  const typed = searchWords(words);
  const wholePath = words.includes("/");
  return paths
    .flatMap((path) => {
      const name = wholePath ? path : path.slice(path.lastIndexOf("/") + 1);
      const match = typed.length === 0 ? "name" : matchName({ name, project: null }, typed);
      if (match === null) return [];
      return [{ path, by: [Number(match === "typo"), path.split("/").length] as const }];
    })
    .toSorted(
      (a, b) =>
        a.by[0] - b.by[0] ||
        a.by[1] - b.by[1] ||
        a.path.length - b.path.length ||
        a.path.localeCompare(b.path),
    )
    .slice(0, mostFiles)
    .map(({ path }) => path);
}
