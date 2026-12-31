// A locked Page: what it says and how it looks stay as they are until the person unlocks it,
// so that nothing in it is changed by a slip, nor by Claude (`setLocked` on the server). In the
// top bar a sign says so, and a press on it unlocks; its "…" locks it.

import type { Page } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { setLocked } from "./pages-query.ts";

export function LockedSign({ page }: { page: Page }) {
  const queryClient = useQueryClient();
  if (!page.locked) return null;
  return (
    <Button
      variant="ghost"
      size="sm"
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
      <Lock />
      {/* A short bar, or that of a card, has room for the sign only. */}
      <span className="hidden @2xl/bar:inline">{t("pages.lock.locked")}</span>
    </Button>
  );
}
