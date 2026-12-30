// What the person does about a Template that makes rows by itself: when it does, and making
// one from a row. The rows are made on the server, a moment later.

import { databaseOf, pageTitle, type Page, type Repeat } from "@loom/contract";
import { repeatInWords, repeatNames, tidyRepeat, withRepeat } from "@loom/databases";
import { toast } from "@loom/ui/components/sonner";
import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import { aheadOf, atOnce, databaseNow, did } from "../databases/database-query.ts";
import { remember, wayBackFrom, type Way } from "../databases/ways-back.ts";
import { sayFailed } from "../failure.ts";
import { addMade } from "../live/live-query.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { allSent } from "../pages/unsent-store.ts";
import { orpc } from "../rpc/client.ts";
import { rowGoes } from "../trash/deleting.ts";

/** Has a Template of this Database make rows by itself, or with null no more. */
export async function setRepeat(
  queryClient: QueryClient,
  databaseId: string,
  template: Page,
  repeat: Repeat | null,
): Promise<void> {
  const to = repeat && tidyRepeat(repeat);
  const setting = new MutationObserver(
    queryClient,
    orpc.database.setRepeat.mutationOptions(atOnce),
  );
  const answer = await aheadOf(
    queryClient,
    {
      databaseId,
      apply: (known) => ({ ...known, setup: withRepeat(known.setup, template.id, to) }),
    },
    () => setting.mutate({ databaseId, template: template.id, repeat: to }),
    "change when it repeats",
  );
  if (!answer || answer.changes.length === 0) return;
  const title = pageTitle(template);
  if (to)
    did(queryClient, `“${title}” repeats ${inWords(queryClient, databaseId, to)}`, answer.changes);
  else {
    const description = "Rows still to come that nobody changed are in the Trash.";
    did(queryClient, `“${title}” doesn't repeat any more`, answer.changes, { description });
  }
}

/** Makes a Template from a row, which repeats like this. False when that failed, which it says. */
export async function repeatRow(
  queryClient: QueryClient,
  row: Page,
  repeat: Repeat,
): Promise<boolean> {
  const title = pageTitle(row);
  // The server copies what it has, so the last words have to be there.
  if (!(await allSent(row.id))) {
    toast.error(`Couldn't repeat “${title}”`, {
      description: "What you typed last isn't sent yet.",
    });
    return false;
  }
  const making = new MutationObserver(queryClient, orpc.database.repeatRow.mutationOptions(atOnce));
  const call = making.mutate({ pageId: row.id, repeat: tidyRepeat(repeat) });
  const goes = call.then(
    // First its repeat, which takes the rows it made along.
    ({ template, changes }) =>
      together([wayBackFrom(queryClient, changes), rowGoes(queryClient, template)]),
    () => null,
  );
  const home = databaseOf(queryClient.getQueryData(pagesQuery.queryKey) ?? [], row);
  const act = home && remember(queryClient, home.id, goes);
  try {
    const { template } = await call;
    addMade(queryClient, pagesQuery, template);
    const undo = act?.undo ?? (() => void goes.then((way) => way?.()));
    const words = home ? inWords(queryClient, home.id, repeat) : repeatInWords(repeat);
    const line = toast(`“${title}” repeats ${words}`, {
      description: "Made a Template from it. This row is the first.",
      action: { label: "Undo", onClick: undo },
    });
    act?.saidBy(line);
    return true;
  } catch (error) {
    sayFailed(`repeat “${title}”`, error);
    return false;
  }
}

/** "every month, for each Contract", by what is known of its Database. */
function inWords(queryClient: QueryClient, databaseId: string, repeat: Repeat): string {
  const known = databaseNow(queryClient, databaseId);
  return repeatInWords(repeat, undefined, known && repeatNames(repeat, known.setup));
}

/** Several ways one after the other, and all of them again in turn. */
const together =
  (ways: readonly Way[]): Way =>
  async () => {
    const back: Way[] = [];
    for (const way of ways) {
      const again = await way();
      if (again) back.unshift(again);
    }
    return back.length > 0 ? together(back) : null;
  };
