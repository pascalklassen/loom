// Titles: a Session's from its first message, and a new Workspace's from what
// it is made from. The server gives them; New Workspace shows the same title
// before the Workspace exists.

/**
 * The first line of a message, short enough for a sidebar: at most 80
 * characters, cut at a word when one ends late enough, never mid-word.
 */
export function titleFrom(text: string): string {
  return atMost(text.trim().split(/\r?\n/, 1)[0] ?? "", 80);
}

/** As long as a Workspace's name may be. */
export const maxWorkspaceName = 200;

/** The name a Source's title gives a Workspace: a Page's may be longer than a name. */
export const nameFromSource = (title: string): string => atMost(title, maxWorkspaceName);

/** Cut at a word when one ends in its second half, never mid-word. */
function atMost(line: string, most: number): string {
  if (line.length <= most) return line;
  const cut = line.slice(0, most - 1);
  const space = cut.lastIndexOf(" ");
  const kept = space >= most / 2 ? cut.slice(0, space) : cut;
  return `${kept.replace(/[\s,;:.]+$/, "")}…`;
}

/**
 * A new Workspace's title: its name as typed, else its Source's title, else
 * the name of the branch of the person's it works on, else its first
 * message's first line; empty when it has none of them.
 */
export function workspaceTitle(made: {
  name?: string | undefined;
  source?: { title: string } | undefined;
  branch?: string | undefined;
  text?: string | undefined;
}): string {
  return (
    made.name?.trim() ||
    (made.source && nameFromSource(made.source.title)) ||
    made.branch ||
    (made.text ? titleFrom(made.text) : "")
  );
}
