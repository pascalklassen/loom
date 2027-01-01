// One act of the person's in a Database or on Pages that shows before the server has
// answered: what shows at once, the call, taking all of it back when that is refused, with
// the reason, and the way back for Ctrl+Z (ways-back.ts). Who acts never puts anything back.
//
// A change of a Database shows over what the server told (`useAhead`) until the call is
// answered, so what comes meanwhile goes under it. Pages are changed in their list itself,
// and one that was changed again meanwhile isn't put back.

import type { DatabaseSnapshot, Page } from "@loom/contract";
import { hashKey, type QueryClient } from "@tanstack/react-query";
import { sayWithReason } from "../failure.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { openTasksQuery, withStatus, type Given } from "../tasks/open-tasks-query.ts";
import { change, useAhead } from "./database-query.ts";
import { remember, rememberChanges, type Remembered, type Way } from "./ways-back.ts";

/** What an act changes. Where only the answer tells, it names no more than its Database. */
export interface Changed {
  databaseId?: string | undefined;
  /** Makes the change to that Database. Made to what has it already, it changes nothing. */
  apply?: (known: DatabaseSnapshot) => DatabaseSnapshot;
  /** The values it gives rows, for the list of open Tasks. */
  gives?: readonly Given[];
  /** Pages as it makes them. */
  pages?: readonly Page[];
  /**
   * The Database the person is at, whose Ctrl+Z takes it back: the one it changes unless
   * said. Without either there is no Ctrl+Z.
   */
  at?: string | undefined;
}

interface Ahead<Answer> extends Changed {
  /** It makes rows besides, which go into the Trash as it is taken back. */
  makesRows?: boolean;
  /** The way back, where that isn't by the changes its answer names. */
  back?: (answer: Answer) => Way;
  /** Shows what only the answer tells, in the same moment as the rest becomes what is known. */
  answered?: (answer: Answer, act: Remembered | undefined) => void;
}

/**
 * Shows a change while its call is on the way, and answers with what the server says. Null
 * when it was refused: then all is as it was, and the person is told.
 */
export async function aheadOf<Answer>(
  queryClient: QueryClient,
  ahead: Ahead<Answer>,
  call: () => Promise<Answer>,
  /** What to say when it fails: "Couldn't …". */
  failed: string,
  /** What the person loses with it, for them to type again. */
  lost = "",
): Promise<Answer | null> {
  const { databaseId, apply, gives = [], pages = [], answered } = ahead;
  const putBack = showPages(queryClient, pages);
  const shown = databaseId !== undefined && apply && { databaseId, apply, gives };
  if (shown) useAhead.setState(({ changes }) => ({ changes: [...changes, shown] }));
  // The cache tells its readers a moment later, each by itself. This has every View of a
  // Database read all of it now, or a new card would first stand among those without a value.
  const over = () => {
    if (databaseId === undefined) return;
    useAhead.setState(({ changes }) => ({ changes: changes.filter((each) => each !== shown) }));
  };
  const calling = call();
  const act = rememberIt(queryClient, ahead, calling);
  let answer: Answer;
  try {
    answer = await calling;
  } catch (error) {
    over();
    putBack();
    sayWithReason(failed, error, { before: lost });
    return null;
  }
  // The server's own word of it may come later, so the change goes into what is known now.
  if (shown) change(queryClient, shown.databaseId, shown.apply);
  if (gives.length > 0) {
    queryClient.setQueryData(
      openTasksQuery.queryKey,
      (list) => list && gives.reduce(withStatus, list),
    );
  }
  answered?.(answer, act);
  over();
  return answer;
}

function rememberIt<Answer>(
  queryClient: QueryClient,
  { databaseId, at = databaseId, makesRows = false, back }: Ahead<Answer>,
  calling: Promise<Answer>,
): Remembered | undefined {
  if (at === undefined) return undefined;
  if (!back) return rememberChanges(queryClient, at, calling, { withPages: makesRows });
  return remember(
    queryClient,
    at,
    calling.then(back, () => null),
  );
}

/** Shows them in the list, and answers with the way back. */
function showPages(queryClient: QueryClient, changed: readonly Page[]): () => void {
  if (changed.length === 0) return () => {};
  const ahead = new Map(changed.map((page) => [page.id, page]));
  const known = queryClient.getQueryData(pagesQuery.queryKey) ?? [];
  const before = new Map(known.map((page) => [page.id, page]));
  const swap = (swapped: (page: Page) => Page) =>
    queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (pages) => pages?.map(swapped));
  swap((page) => ahead.get(page.id) ?? page);
  // The cache keeps its own copies.
  const untouched = (page: Page) => hashKey([page]) === hashKey([ahead.get(page.id)]);
  return () => swap((page) => (untouched(page) ? (before.get(page.id) ?? page) : page));
}
