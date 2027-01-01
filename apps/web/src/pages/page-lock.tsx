// A locked Page: what it says and how it looks stay as they are until the person unlocks it,
// so that nothing in it is changed by a slip, nor by Claude (`setLocked` on the server). In the
// top bar a sign says so, and a press on it unlocks; its "…" locks it. A phone's bar and that of a
// card have no room for it: there it stands beside the icon, where "Add cover" would be.

import type { Page } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { setLocked } from "./page-changes.ts";

export function LockedSign({
  page,
  onPicture = false,
}: {
  page: Page;
  /** It stands on the Page's cover, beside an emoji that does. */
  onPicture?: boolean;
}) {
  const queryClient = useQueryClient();
  if (!page.locked) return null;
  return (
    <Button
      variant={onPicture ? "on-picture" : "ghost"}
      size="sm"
      className={cn(onPicture && "-mt-5 self-start")}
      aria-label={t("pages.lock.lockedUnlock")}
      title={t("pages.lock.unlockThis")}
      onClick={async () => {
        if (!(await setLocked(queryClient, page, false))) return;
        toast(t("pages.lock.unlocked"), {
          action: {
            label: t("pages.lock.again"),
            onClick: () => void setLocked(queryClient, page, true),
          },
        });
      }}
    >
      <Lock data-icon="inline-start" />
      {t("pages.lock.locked")}
    </Button>
  );
}
