// The person's own themes, live from the server, which reads their files as
// they are saved.

import { applyListDelta, type ListDelta, type OwnTheme } from "@loom/contract";
import { t } from "@loom/language";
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
  if (!own) return t("settings.theme.ownUntilBack");
  return own.theme ? t("settings.theme.keepsLast") : t("settings.theme.ownUntilFixed");
}

export interface ThemeTrouble {
  message: string;
  /** Loom's own theme shows instead. */
  showsLooms: boolean;
}

/** What is wrong with the theme that was picked, for a message; null when nothing is. */
export function troubleWith(id: string, own: OwnTheme | undefined): ThemeTrouble | null {
  const file = id;
  const instead = insteadOf(own);
  if (!own) return { message: t("settings.theme.gone", { file, instead }), showsLooms: true };
  if (own.broken) {
    const { line } = own.broken;
    const said = { file, why: plain(own.broken.message), instead };
    return {
      message:
        line === null
          ? t("settings.theme.cantRead", said)
          : t("settings.theme.cantReadAt", { ...said, line }),
      showsLooms: own.theme === null,
    };
  }
  const [first, ...others] = own.problems;
  if (!first) return null;
  const said = { file, at: first.at, why: plain(first.message) };
  return {
    message:
      others.length > 0
        ? t("settings.theme.someFallBack", { ...said, count: others.length })
        : t("settings.theme.oneFallsBack", said),
    showsLooms: false,
  };
}

/** Without the backticks that set code in mono where that can be shown. */
const plain = (message: string) => message.replaceAll("`", "");
