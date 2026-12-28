// The person's own themes, live from the server, which reads their files as
// they are saved.

import { applyListDelta, type ListDelta, type OwnTheme } from "@loom/contract";
import { useQuery } from "@tanstack/react-query";
import { liveQueryOptions, streamOf } from "../live/live-query.ts";
import { client } from "../rpc/client.ts";

export const ownThemesQuery = liveQueryOptions<OwnTheme[], ListDelta<OwnTheme>>({
  queryKey: ["theme", "list"],
  open: (resumeFrom, signal) =>
    streamOf(client.theme.list(undefined, { lastEventId: resumeFrom, signal })),
  apply: applyListDelta,
});

/** Every theme of the person's own, or undefined until the first snapshot. */
export function useOwnThemes(): OwnTheme[] | undefined {
  return useQuery(ownThemesQuery).data;
}

/** What Loom does about a file it can't read, or one that is gone. */
export function insteadOf(own: OwnTheme | undefined): string {
  if (!own) return "Loom shows its own theme until the file is back or you pick another.";
  return own.theme
    ? "Loom keeps the last version that worked."
    : "Loom shows its own theme until the file is fixed.";
}

export interface ThemeTrouble {
  message: string;
  /** Loom's own theme shows instead. */
  showsLooms: boolean;
}

/** What is wrong with the theme that was picked, for a message; null when nothing is. */
export function troubleWith(id: string, own: OwnTheme | undefined): ThemeTrouble | null {
  if (!own) return { message: `${id} is gone. ${insteadOf(own)}`, showsLooms: true };
  if (own.broken) {
    const { line, message } = own.broken;
    const where = line === null ? "" : `, line ${line}`;
    return {
      message: `Can't read ${id}${where}. ${plain(message)} ${insteadOf(own)}`,
      showsLooms: own.theme === null,
    };
  }
  const [first, ...others] = own.problems;
  if (!first) return null;
  const more = others.length > 0 ? ` Settings lists ${others.length} more.` : "";
  return {
    message: `${id}: ${first.at} falls back. ${plain(first.message)}${more}`,
    showsLooms: false,
  };
}

/** Without the backticks that set code in mono where that can be shown. */
const plain = (message: string) => message.replaceAll("`", "");
