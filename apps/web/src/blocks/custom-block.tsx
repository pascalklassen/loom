// A custom block where a Page shows it: at work in its frame, or why it isn't.

import type { FromBlock } from "@loom/blocks";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { TriangleAlert } from "lucide-react";
import { use, useState, type ReactNode } from "react";
import { AskClaude } from "../pages/page-chat.ts";
import { canRunBlocks } from "./can-run.ts";
import { LockedFrame } from "./locked-frame.tsx";

export function CustomBlock({ code, title }: { code: string | null; title: string }) {
  const ask = use(AskClaude);
  if (code === null) {
    return <Says act={ask && <AskButton ask={() => ask()} />}>{t("blocks.empty")}</Says>;
  }
  if (!canRunBlocks()) return <Says>{t("blocks.cantRunHere")}</Says>;
  return <Running key={code} code={code} title={title} />;
}

function Running({ code, title }: { code: string; title: string }) {
  const ask = use(AskClaude);
  // The first says most: what comes after it often follows from it.
  const [trouble, setTrouble] = useState<string | null>(null);
  const [heard] = useState(() => ({ words, line }: Extract<FromBlock, { type: "trouble" }>) => {
    const where = line === undefined ? words : t("blocks.atLine", { words, line });
    setTrouble((first) => first ?? where);
  });
  return (
    <div className="flex flex-col gap-3">
      <LockedFrame code={code} title={title} onTrouble={heard} />
      {trouble !== null && (
        <Says
          sign={
            <TriangleAlert
              aria-hidden
              className="mt-0.75 size-3.5 shrink-0 text-needs-you-foreground"
            />
          }
          act={ask && <AskButton ask={() => ask(trouble)} />}
        >
          {t("blocks.trouble")}{" "}
          <span className="text-muted-foreground wrap-anywhere">{trouble}</span>
        </Says>
      )}
    </div>
  );
}

const AskButton = ({ ask }: { ask: () => void }) => (
  <Button variant="outline" onClick={ask}>
    {t("blocks.askClaude")}
  </Button>
);

/** What Loom says of a block, on a card in its place or under it. */
const Says = ({
  children,
  sign,
  act,
}: {
  children: ReactNode;
  sign?: ReactNode;
  act?: ReactNode;
}) => (
  <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg bg-card p-3">
    <div className="flex min-w-0 flex-1 basis-56 gap-2 text-row">
      {sign}
      <p className="min-w-0">{children}</p>
    </div>
    {act}
  </div>
);
