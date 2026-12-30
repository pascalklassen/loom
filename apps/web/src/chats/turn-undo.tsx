// The Undo of a turn's changes to Pages, in its summary: one button for all of
// them and one for each Page, which then say Redo, and what was left as it is
// because it was changed since.

import { keptWholeSince, pageTitle, type LeftAlone, type UndonePage } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import { sayFailed } from "../failure.ts";
import { usePages } from "../pages/pages-query.ts";
import { orpc } from "../rpc/client.ts";
import { entryOfPage, useTrash } from "../trash/trash-query.ts";
import { useNow } from "../workspaces/workspace-age.ts";
import type { ChangedPage, TranscriptRow } from "./transcript.ts";

/** How many passages of a Page, or rows of a Database, are named before the rest is only counted. */
const namedAtMost = 3;

/** What became of a Page's changes, at the end of its row; undefined where it is what the turn did. */
type Outcome = "In the Trash" | "Deleted for good" | "Undone" | "Undone in part" | "Left as it is";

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
      if (turn && isGone(page)) return "Deleted for good";
      if (!isUndone(page)) return undefined;
      const left = undone.find(({ id }) => id === page.id)!.left;
      if (left.some(({ what }) => what === "page" || what === "holds" || what === "trash")) {
        return "Left as it is";
      }
      if (left.length > 0) return "Undone in part";
      return entryOfPage(trash, page.id) ? "In the Trash" : "Undone";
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
  /** What it is about, where the button itself doesn't say. */
  about?: { shown: boolean; words: string };
  size?: "xs" | "sm";
}) {
  const verb = undo.again ? "Redo" : "Undo";
  const take = useMutation(
    orpc.session.undoTurn.mutationOptions({
      onError: (error) => sayFailed(undo.again ? "redo the changes" : "undo the changes", error),
    }),
  );
  return (
    <Button
      variant="ghost"
      size={size}
      aria-disabled={take.isPending || undefined}
      aria-label={about && !about.shown ? `${verb} ${about.words}` : undefined}
      onClick={() => {
        if (!take.isPending) take.mutate(undo);
      }}
    >
      {about?.shown ? `${verb} ${about.words}` : verb}
    </Button>
  );
}

/** What the last Undo or Redo left as it is, a line for each Page. */
export function LeftAsItIs({ undone = [] }: { undone: readonly UndonePage[] | undefined }) {
  const pages = usePages();
  const left = undone.filter((page) => page.left.length > 0);
  // Always there, so that a screen reader hears of what comes into it.
  return (
    <div role="status" aria-label="Left as it is" className="px-2 text-row">
      {left.length > 0 && (
        <div className="flex flex-col gap-0.5 pt-0.5 pb-1.5">
          <p className="text-muted-foreground">Changed since, so left as it is:</p>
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

/** The parts of a Page that go by a Property's name. */
type OfProperty = Extract<LeftAlone, { property: string }>;

const parts: Record<
  Exclude<LeftAlone["what"], "text" | "view" | "renamed" | OfProperty["what"]>,
  string
> = {
  title: "its title",
  icon: "its icon",
  place: "where it is",
  database: "that it is a Database",
  "every-template": "which Template every new row starts from",
  repeat: "when a Template makes rows by itself",
  "quick-entry": "what Quick note asks for",
  "due-date": "which Date is the due date",
  page: "the whole Page",
  holds: "the whole Page, for one inside it",
  trash: "the whole Page, which is in the Trash",
};

const ofProperty: Record<
  Exclude<OfProperty["what"], "option" | "held">,
  (name: string) => string
> = {
  // One that nobody can name any more.
  value: (name) => name || "what was in a Property that is gone for good",
  name: (name) => `the name of ${name}`,
  property: (name) => `the Property ${name}`,
  type: (name) => `the type of ${name}`,
  look: (name) => `how ${name} looks`,
  limit: (name) => `what ${name} links to`,
  formula: (name) => `the Formula of ${name}`,
  sets: (name) => `what ${name} sets`,
  remind: (name) => `when ${name} reminds`,
  "today-when": (name) => `when Loom puts today in ${name}`,
  hidden: (name) => `whether ${name} is hidden`,
};

const listed = new Intl.ListFormat("en-GB");

/** "Wood of Skiff", for each row that was filled in since. */
function rowsInWords(left: readonly LeftAlone[]): string[] {
  const held = left.filter((each) => each.what === "held");
  return [...Map.groupBy(held, ({ property }) => property)].flatMap(([property, rows]) => {
    const more = rows.length - namedAtMost;
    return [
      ...rows.slice(0, namedAtMost).map(({ row }) => `${property} of ${row}`),
      ...(more > 0 ? [`${property} of ${more} more ${more === 1 ? "row" : "rows"}`] : []),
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
      return [`${left.option} in ${left.property}`];
    case "renamed": {
      const where = left.property ? ` in ${left.property}` : "";
      return [`the name ${left.name}${where} (it is back as ${left.now})`];
    }
    case "view":
      return [left.view ? `the View “${left.view}”` : "a View that is gone"];
    default:
      return ["property" in left ? ofProperty[left.what](left.property) : parts[left.what]];
  }
}

/** "“Tell the harbour master”, its title and where it is" */
export function leftInWords(left: readonly LeftAlone[]): string {
  const passages = left.flatMap((each) => (each.what === "text" ? [each.words] : []));
  const said = passages.slice(0, namedAtMost).map((words) => (words ? `“${words}”` : "its text"));
  const more = passages.length - said.length;
  const all = [
    ...said,
    ...(more > 0 ? [`${more} more ${more === 1 ? "passage" : "passages"}`] : []),
    ...rowsInWords(left),
    ...left.flatMap(partInWords),
  ];
  return listed.format(all);
}
