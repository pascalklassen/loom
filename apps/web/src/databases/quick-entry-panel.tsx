// "Quick note" in a View's "…": what the box for a few words asks for beside the title,
// when it makes a row of this Database. The rows are the same in every View, and so is this.

import type { DatabaseSetup } from "@loom/contract";
import { quickEntryOf, quickProperties, titleNameOf } from "@loom/databases";
import { t } from "@loom/language";
import { Panel } from "@loom/ui/components/panel";
import { MutationObserver, useQueryClient } from "@tanstack/react-query";
import { orpc } from "../rpc/client.ts";
import { aheadOf } from "./ahead.ts";
import { atOnce } from "./database-query.ts";
import { PropertyLines } from "./property-lines.tsx";
import { inFrontOf } from "./use-drag-order.tsx";

export function QuickEntryPanel({
  databaseId,
  setup,
  at,
  close,
}: {
  databaseId: string;
  setup: DatabaseSetup;
  /** Null while it is shut. */
  at: HTMLElement | null;
  close: () => void;
}) {
  const queryClient = useQueryClient();
  const properties = quickProperties(setup);
  const picked = quickEntryOf(setup).map(({ id }) => id);
  const askFor = (ids: string[]) => {
    const asking = new MutationObserver(
      queryClient,
      orpc.database.setQuickEntry.mutationOptions(atOnce),
    );
    void aheadOf(
      queryClient,
      {
        databaseId,
        apply: (known) => ({ ...known, setup: { ...known.setup, quickEntry: ids } }),
      },
      () => asking.mutate({ databaseId, properties: ids }),
      t("databases.failed.quickEntry"),
    );
  };
  return (
    <Panel open={at !== null} anchor={at} title={t("quickNote.title")} kind="lines" onClose={close}>
      <p className="text-row text-pretty text-muted-foreground">
        {properties.length > 0
          ? t("databases.quickNoteHas", { title: titleNameOf(setup) })
          : t("databases.quickNoteOnly", { title: titleNameOf(setup) })}
      </p>
      <PropertyLines
        properties={properties}
        picked={picked}
        words={{
          picked: t("databases.setup.asksFor"),
          others: t("databases.setup.asksNotFor"),
          pick: (property) => t("databases.setup.askFor", { property }),
        }}
        place={(id, before) => askFor(inFrontOf(picked, id, before))}
        pick={(id, isPicked) =>
          askFor(isPicked ? [...picked, id] : picked.filter((each) => each !== id))
        }
      />
    </Panel>
  );
}
