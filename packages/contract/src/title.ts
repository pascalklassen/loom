// Titles: a Session's from its first message, and a new Workspace's from what
// it is made from. The server gives them; New Workspace shows the same title
// before the Workspace exists.

import type { WorkspaceSource } from "./workspace.ts";

/**
 * The first line of a message, short enough for a sidebar: at most 80
 * characters, cut at a word when one ends late enough, never mid-word.
 */
export function titleFrom(text: string): string {
  const line = text.trim().split(/\r?\n/, 1)[0] ?? "";
  if (line.length <= 80) return line;
  const cut = line.slice(0, 79);
  const space = cut.lastIndexOf(" ");
  const kept = space >= 40 ? cut.slice(0, space) : cut;
  return `${kept.replace(/[\s,;:.]+$/, "")}…`;
}

/**
 * A new Workspace's title: its name as typed, else its Source's title, else
 * the name of the branch of the person's it works on, else its first
 * message's first line; empty when it has none of them.
 */
export function workspaceTitle(made: {
  name?: string | undefined;
  source?: Pick<WorkspaceSource, "title"> | undefined;
  branch?: string | undefined;
  text?: string | undefined;
}): string {
  return (
    made.name?.trim() ||
    made.source?.title ||
    made.branch ||
    (made.text ? titleFrom(made.text) : "")
  );
}
