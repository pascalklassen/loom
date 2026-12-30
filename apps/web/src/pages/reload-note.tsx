// A note in place of what this window can't show or keep any more, with the way
// on: a reload.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import type { ReactNode } from "react";

export function ReloadNote({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-card p-3">
      <p className="min-w-0 flex-1 text-row">{children}</p>
      <Button variant="outline" onClick={() => location.reload()}>
        {t("pages.reload")}
      </Button>
    </div>
  );
}
