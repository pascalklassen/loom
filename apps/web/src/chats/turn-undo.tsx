// The Undo of a turn's changes to Pages, in its summary: one button for all of
// them and one for each Page, which then say Redo, and what was left as it is
// because it was changed since.

import { keptWholeSince, pageTitle, type LeftAlone, type UndonePage } from "@loom/contract";
import { listed, t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import { sayWithReason } from "../failure.ts";
import { usePages } from "../pages/pages-query.ts";
import { orpc } from "../rpc/client.ts";
import { entryOfPage, useTrash } from "../trash/trash-query.ts";
import { useNow } from "../workspaces/workspace-age.ts";
import type { ChangedPage, TranscriptRow } from "./transcript.ts";

/** How many passages of a Page, or rows of a Database, are named before the rest is only counted. */
const namedAtMost = 3;

/** What became of a Page's changes, at the end of its row; undefined where it is what the turn did. */
type Outcome = "inTrash" | "deletedForGood" | "undone" | "undoneInPart" | "leftAsItIs";

interface Undo {
  sessionId: string;
  turn: string;
  again: boolean;
  pageIds?: string[];
}

export interface UndoneInTurn {
  outcomeOf: (page: ChangedPage) => Outcome | undefined;
  /** The Undo of some Pages, or of all the turn changed. Null where there is none. */
  undoOf: (some?: readonly ChangedPage[]) => Undo | null;
  /** Its 30 days are over. */
  ended: boolean;
}

/** Where the Undo of a turn stands, as its summary shows it. */
export function useUndoneInTurn(
  sessionId: string,
  { pages, turn, undone = [] }: Extract<TranscriptRow, { kind: "changes" }>,
): UndoneInTurn {
  const kept = usePages();
  const trash = useTrash();
  const now = useNow();
  const ended = turn !== undefined && turn.at < keptWholeSince(now);
  const isUndone = ({ id }: ChangedPage) => undone.some((page) => page.id === id && page.undone);
  const isGone = ({ id }: ChangedPage) =>
    kept !== undefined &&
    trash !== undefined &&
    !kept.some((page) => page.id === id) &&
    !entryOfPage(trash, id);
  return {
    ended,
    outcomeOf: (page) => {
      if (turn && isGone(page)) return "deletedForGood";
      if (!isUndone(page)) return undefined;
      const left = undone.find(({ id }) => id === page.id)!.left;
      if (left.some(({ what }) => what === "page" || what === "holds" || what === "trash")) {
        return "leftAsItIs";
      }
      if (left.length > 0) return "undoneInPart";
      return entryOfPage(trash, page.id) ? "inTrash" : "undone";
    },
    undoOf: (some) => {
      const about = (some ?? pages).filter((each) => !isGone(each));
      if (!turn || ended || about.length === 0) return null;
      return {
        sessionId,
        turn: turn.id,
        again: about.every(isUndone),
        ...(some ? { pageIds: about.map(({ id }) => id) } : {}),
      };
    },
  };
}

/** Undo, or Redo once it was undone: the same button, so it keeps the focus. */
export function UndoButton({
  undo,
  about,
  size = "xs",
}: {
  undo: Undo;
  /** What it is about: said on the button for all of a turn's Pages, and else only by its name. */
  about: "pages" | "unnamed" | { title: string };
  size?: "xs" | "sm";
}) {
  const does = undo.again ? "redo" : "undo";
  const verb = undo.again ? t("chats.undo.redo") : t("common.undo");
  const whole =
    typeof about === "string"
      ? t(`chats.undo.${does}Pages`)
      : t(`chats.undo.${does}In`, { title: about.title });
  const take = useMutation(
    orpc.session.undoTurn.mutationOptions({
      onError: (error) => sayWithReason(t(`chats.failed.${does}`), error),
    }),
  );
  return (
    <Button
      variant="ghost"
      size={size}
      aria-disabled={take.isPending || undefined}
      aria-label={about === "pages" ? undefined : whole}
      onClick={() => {
        if (!take.isPending) take.mutate(undo);
      }}
    >
      {about === "pages" ? whole : verb}
    </Button>
  );
}

/** What the last Undo or Redo left as it is, a line for each Page. */
export function LeftAsItIs({ undone = [] }: { undone: readonly UndonePage[] | undefined }) {
  const pages = usePages();
  const left = undone.filter((page) => page.left.length > 0);
  // Always there, so that a screen reader hears of what comes into it.
  return (
    <div role="status" aria-label={t("chats.undo.became.leftAsItIs")} className="px-2 text-row">
      {left.length > 0 && (
        <div className="flex flex-col gap-0.5 pt-0.5 pb-1.5">
          <p className="text-muted-foreground">{t("chats.undo.changedSince")}</p>
          <ul className="flex flex-col gap-0.5">
            {left.map((page) => (
              <li key={page.id} className="wrap-anywhere">
                <span className="font-medium text-strong">
                  {pageTitle(pages?.find(({ id }) => id === page.id) ?? page)}:
                </span>{" "}
                {leftInWords(page.left)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** "Wood of Skiff", for each row that was filled in since. */
function rowsInWords(left: readonly LeftAlone[]): string[] {
  const held = left.filter((each) => each.what === "held");
  return [...Map.groupBy(held, ({ property }) => property)].flatMap(([property, rows]) => {
    const more = rows.length - namedAtMost;
    return [
      ...rows.slice(0, namedAtMost).map(({ row }) => t("chats.left.ofRow", { property, row })),
      ...(more > 0 ? [t("chats.left.ofRows", { property, count: more })] : []),
    ];
  });
}

/** One part of a Page or a Database; none for a passage and a row, of which there may be many. */
function partInWords(left: LeftAlone): string[] {
  switch (left.what) {
    case "text":
    case "held":
      return [];
    case "option":
      return [t("chats.left.option", { option: left.option, property: left.property })];
    case "renamed": {
      const { name, now, property } = left;
      return [
        property
          ? t("chats.left.renamedIn", { name, property, now })
          : t("chats.left.renamed", { name, now }),
      ];
    }
    case "view":
      return [left.view ? t("chats.left.view", { view: left.view }) : t("chats.left.viewGone")];
    case "value":
      return [left.property || t("chats.left.valueGone")];
    case "style":
      return [t(`chats.leftStyle.${left.part}`)];
    default:
      return [
        "property" in left
          ? t(`chats.leftOf.${left.what}`, { property: left.property })
          : t(`chats.left.${left.what}`),
      ];
  }
}

/** "“Tell the harbor master”, its title and where it is" */
export function leftInWords(left: readonly LeftAlone[]): string {
  const passages = left.flatMap((each) => (each.what === "text" ? [each.words] : []));
  const said = passages
    .slice(0, namedAtMost)
    .map((words) => (words ? t("common.quoted", { title: words }) : t("chats.left.text")));
  const more = passages.length - said.length;
  return listed([
    ...said,
    ...(more > 0 ? [t("chats.left.passages", { count: more })] : []),
    ...rowsInWords(left),
    ...left.flatMap(partInWords),
  ]);
}
