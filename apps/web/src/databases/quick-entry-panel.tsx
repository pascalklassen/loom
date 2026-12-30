// "Quick note" in a View's "…": what the box for a few words asks for beside the title,
// when it makes a row of this Database. The rows are the same in every View, and so is this.

import type { DatabaseSetup } from "@loom/contract";
import { quickEntryOf, quickProperties, titleNameOf } from "@loom/databases";
import { Panel } from "@loom/ui/components/panel";
import { MutationObserver, useQueryClient } from "@tanstack/react-query";
import { orpc } from "../rpc/client.ts";
import { aheadOf, atOnce } from "./database-query.ts";
import { PropertyLines } from "./property-lines.tsx";
import { inFrontOf } from "./use-drag-order.tsx";

const words = { picked: "Asks for", others: "Doesn't ask for", pick: "Ask for" };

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
      "change what Quick note asks for",
    );
  };
  return (
    <Panel open={at !== null} anchor={at} title="Quick note" kind="lines" onClose={close}>
      <p className="text-row text-pretty text-muted-foreground">
        {properties.length > 0
          ? `A row from Quick note has its ${titleNameOf(setup)}, and what you ask for here.`
          : `A row from Quick note has only its ${titleNameOf(setup)}: there is no Text, Number, Date, Checkbox, Choice or Status here to ask for.`}
      </p>
      <PropertyLines
        properties={properties}
        picked={picked}
        words={words}
        place={(id, before) => askFor(inFrontOf(picked, id, before))}
        pick={(id, isPicked) =>
          askFor(isPicked ? [...picked, id] : picked.filter((each) => each !== id))
        }
      />
    </Panel>
  );
}
