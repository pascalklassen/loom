// The address of a Page that isn't in Loom any more. What was typed in it and not sent
// still knows its name.

import { pageTitle } from "@loom/contract";
import { t } from "@loom/language";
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
  if (!kept) return <Gone note={t("pages.gone.notHere")} />;
  return (
    <Gone title={pageTitle({ title: kept.called })} note={whyGone(kept.unsent, restoredAt)}>
      <UnsentWords pageId={pageId} />
    </Gone>
  );
}

/** Why it isn't here, by when Loom last went back to a backup: before it was written on, or since. */
function whyGone(unsent: Unsent, restoredAt: number | null): string {
  if (unsent.restoredAt === restoredAt || restoredAt === null) {
    return t("pages.gone.forGood");
  }
  // An older build didn't say.
  if (unsent.restoredAt === undefined) return t("pages.gone.notHere");
  return t("pages.gone.backup");
}
