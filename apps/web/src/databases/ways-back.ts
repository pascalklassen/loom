// The way back from what the person did in each Database, the last thing first: for
// Ctrl+Z, for its Redo, and for the "Undo" of a line that says what was done. It holds
// what this window did since it opened. What was changed again since stays as it is.

import type { LeftAlone } from "@loom/contract";
import { t } from "@loom/language";
import { toast } from "@loom/ui/components/sonner";
import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import { sayWithReason } from "../failure.ts";
import { orpc } from "../rpc/client.ts";
import { isCutOff } from "../rpc/connection.ts";

/** Takes an act back, and answers with the way to do it again; null when that can't be. */
export type Way = () => Promise<Way | null>;

interface Act {
  /** It may still be on its way to the server; null when it failed or changed nothing. */
  way: Promise<Way | null>;
  /** The line that says it was done, which goes with it. */
  line?: string | number;
}

interface Done {
  back: Act[];
  again: Act[];
  /** One at a time, in the order they were asked for. */
  turn: Promise<void>;
}
/** By Database, in each window. */
const doneIn = new WeakMap<QueryClient, Map<string, Done>>();
const doneOf = (queryClient: QueryClient, databaseId: string) =>
  doneIn.get(queryClient)?.get(databaseId);
const mostKept = 200;

/** An act, for the line that says it was done. */
export interface Remembered {
  /** Takes it back, unless Ctrl+Z did before. */
  undo: () => void;
  /** Names that line, which goes once the act is taken back. */
  saidBy: (line: string | number) => void;
  /** What it did is gone by itself, so there is nothing to take back. */
  forget: () => void;
}
/** By the changes each made. */
const remembered = new WeakMap<readonly number[], Remembered>();

/** Keeps the way back from what the person does in a Database, from the moment they do it. */
export function remember(
  queryClient: QueryClient,
  databaseId: string,
  way: Promise<Way | null>,
): Remembered {
  const all = doneIn.get(queryClient) ?? new Map<string, Done>();
  doneIn.set(queryClient, all);
  const done = all.get(databaseId) ?? { back: [], again: [], turn: Promise.resolve() };
  all.set(databaseId, done);
  const act = keep(done.back, way);
  done.again = [];
  return {
    undo: () => {
      if (!done.back.includes(act)) return;
      done.turn = done.turn.then(() => void take(done, act, false));
    },
    saidBy: (line) => (act.line = line),
    forget: () => drop(done.back, act),
  };
}

function keep(acts: Act[], way: Promise<Way | null>): Act {
  const act: Act = { way };
  acts.push(act);
  if (acts.length > mostKept) acts.shift();
  void way.then((found) => found ?? drop(acts, act));
  return act;
}

function drop(acts: Act[], act: Act): void {
  const at = acts.indexOf(act);
  if (at !== -1) acts.splice(at, 1);
}

/** The same for a call that answers with the single changes it made. */
export function rememberChanges(
  queryClient: QueryClient,
  databaseId: string,
  call: Promise<unknown>,
  pages: PagesOfIt = {},
): Remembered {
  const act = remember(
    queryClient,
    databaseId,
    call.then(
      (answer) => {
        const { changes = [] } = (answer ?? {}) as { changes?: number[] };
        remembered.set(changes, act);
        return changes.length > 0 ? wayBackFrom(queryClient, changes, pages) : null;
      },
      () => null,
    ),
  );
  return act;
}

/** The Pages an act made: they go into the Trash with it, or come back from these entries. */
interface PagesOfIt {
  withPages?: boolean;
  restore?: readonly string[];
}

export const wayBackFrom =
  (queryClient: QueryClient, changes: readonly number[], pages: PagesOfIt = {}): Way =>
  async () => {
    const taken = await takenBack(queryClient, changes, pages);
    if (!taken) return null;
    const renamed = taken.left.find((each) => each.what === "renamed");
    if (renamed) {
      toast(t("databases.done.renamed", { name: renamed.name, now: renamed.now }), {
        description: t("databases.done.renamedWhy"),
      });
    }
    if (taken.left.some((each) => each.what !== "renamed")) {
      toast(t("databases.done.notAll"), { description: t("databases.done.notAllWhy") });
    }
    if (pages.withPages && taken.trashed.length > 0) {
      return wayBackFrom(queryClient, taken.changes, { restore: taken.trashed });
    }
    if (taken.changes.length === 0) return null;
    return wayBackFrom(queryClient, taken.changes, pages.restore ? { withPages: true } : {});
  };

/** Whether there is something to take back in a Database, or to do again. */
export const mayGoBack = (queryClient: QueryClient, databaseId: string, again: boolean): boolean =>
  (doneOf(queryClient, databaseId)?.[again ? "again" : "back"].length ?? 0) > 0;

/** Takes back the last thing the person did in a Database, or does the last one again. */
export function goBack(queryClient: QueryClient, databaseId: string, again: boolean): void {
  const done = doneOf(queryClient, databaseId);
  if (!done) return;
  done.turn = done.turn.then(async () => {
    const from = again ? done.again : done.back;
    // One that failed was never done, so it is the one before it that is meant.
    while (from.length > 0 && !(await take(done, from.at(-1)!, again))) {
      // Goes on.
    }
  });
}

/** Whether it was there to be taken back. */
async function take(done: Done, act: Act, again: boolean): Promise<boolean> {
  const [from, to] = again ? [done.again, done.back] : [done.back, done.again];
  drop(from, act);
  const way = await act.way;
  if (!way) return false;
  toast.dismiss(act.line);
  try {
    const next = await way();
    if (next) keep(to, Promise.resolve(next));
  } catch {
    // Without a connection nothing was tried, so it is still the last one.
    from.push(act);
  }
  return true;
}

/** The lines that say something went into the Trash, by its id. */
const saidOf = new Map<string, string | number>();

/** Names the line that says something went into the Trash, for `isBack`. */
export const saidGone = (id: string, line: string | number) => void saidOf.set(id, line);

/** Something is out of the Trash again, so the line that said it went there is over. */
export function isBack(id: string): void {
  const line = saidOf.get(id);
  if (line !== undefined) toast.dismiss(line);
  saidOf.delete(id);
}

/** Says what an act did, with its Undo. */
export function did(
  queryClient: QueryClient,
  words: string,
  changes: number[],
  {
    description = "",
    along,
    inTrash,
  }: {
    description?: string | undefined;
    /** The rows that moved on with several that were changed, which it says under the line. */
    along?: readonly string[] | undefined;
    inTrash?: string | null;
  } = {},
): void {
  const moved = along?.length ? t("databases.done.waitingMoved", { count: along.length }) : "";
  const under = [description, moved].filter(Boolean).join(" ");
  const act = remembered.get(changes);
  const undo = act?.undo ?? (() => void wayBackFrom(queryClient, changes)().catch(() => {}));
  const line = toast(words, {
    ...(under ? { description: under } : {}),
    action: { label: t("common.undo"), onClick: undo },
  });
  act?.saidBy(line);
  if (inTrash) saidGone(inTrash, line);
}

/** The same for an act that made Pages, in the Database they are in: its Undo takes them away. */
export function didWithPages(
  queryClient: QueryClient,
  databaseId: string,
  { words, description, changes }: { words: string; description?: string; changes: number[] },
): void {
  const way = wayBackFrom(queryClient, changes, { withPages: true });
  const act = remember(queryClient, databaseId, Promise.resolve(way));
  act.saidBy(toast(words, { description, action: { label: t("common.undo"), onClick: act.undo } }));
}

/** Null when it was refused; throws without a connection. It says either. */
async function takenBack(
  queryClient: QueryClient,
  changes: readonly number[],
  { withPages, restore }: PagesOfIt = {},
): Promise<{ changes: number[]; left: LeftAlone[]; trashed: string[] } | null> {
  // Without a connection a call fails now, and doesn't wait for one without a word.
  const taking = new MutationObserver(
    queryClient,
    orpc.database.takeBack.mutationOptions({ networkMode: "always" }),
  );
  try {
    const { left, ...back } = await taking.mutate({
      changes: [...changes],
      ...(withPages ? { withPages } : {}),
      ...(restore?.length ? { restore: [...restore] } : {}),
    });
    return { ...back, left: left.flatMap((each) => each.left) };
  } catch (error) {
    sayWithReason(t("databases.failed.undo"), error);
    if (isCutOff(error)) throw error;
    return null;
  }
}

/**
 * Takes back what an act changed. False when some of it was changed again since and
 * stays; null when it failed, which it says.
 */
export const takeBack = (queryClient: QueryClient, changes: number[]): Promise<boolean | null> =>
  takenBack(queryClient, changes).then(
    (back) => back && back.left.length === 0,
    () => null,
  );

/** That rows moved on because they wait for one that was changed (docs/adr/0022); "" where none did. */
export const alongInWords = (along: readonly string[] | undefined): string =>
  along?.length ? t("databases.done.movedAlong", { count: along.length }) : "";
