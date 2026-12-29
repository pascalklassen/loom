// The address of a Page that isn't in Loom any more. What was typed in it and not sent
// still knows its name.

import { pageTitle } from "@loom/contract";
import type { Unsent } from "@loom/pages";
import { useBackups } from "../backups/backups-query.ts";
import { Gone } from "../shell/nothing-here.tsx";
import { useUnsent } from "./unsent-store.ts";
import { UnsentWords } from "./unsent-words.tsx";

export function GonePage({ pageId }: { pageId: string }) {
  const kept = useUnsent(({ undelivered }) =>
    Object.values(undelivered).find((each) => each.pageId === pageId),
  );
  const restoredAt = useBackups()?.restoredAt ?? null;
  if (!kept) return <Gone note={noLongerHere} />;
  return (
    <Gone title={pageTitle({ title: kept.called })} note={whyGone(kept.unsent, restoredAt)}>
      <UnsentWords pageId={pageId} />
    </Gone>
  );
}

const noLongerHere = "This Page is no longer in Loom.";

/** Why it isn't here, by when Loom last went back to a backup: before it was written on, or since. */
function whyGone(unsent: Unsent, restoredAt: number | null): string {
  if (unsent.restoredAt === restoredAt || restoredAt === null) {
    return "This Page was deleted for good.";
  }
  // An older build didn't say.
  if (unsent.restoredAt === undefined) return noLongerHere;
  return "Loom has gone back to a backup since, and no longer has this Page.";
}
