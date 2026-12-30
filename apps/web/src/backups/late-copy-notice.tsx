// In the Inbox: the second copy is late, and why. It leads to Settings, where
// the folder can be changed, and goes by itself once the folder has a new copy.

import { t } from "@loom/language";
import { Link } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import { backupsLink } from "../shell/links.ts";
import { useLateCopy } from "./backups-query.ts";

export function LateCopyNotice() {
  const late = useLateCopy();
  if (!late) return null;
  return (
    <Link
      {...backupsLink}
      className="flex min-h-11 items-start gap-2 rounded-xl px-3 py-2.5 text-row shadow-card outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
    >
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-needs-you-foreground" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-strong">{t("backups.late", { count: late.days })}</span>
        <span className="text-2xs text-muted-foreground">{late.why}</span>
      </span>
    </Link>
  );
}
