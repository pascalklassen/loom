// A custom block where a Page shows it: at work in its frame, or why it isn't.

import type { BlockChange, BlockRows, FromBlock } from "@loom/blocks";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import { cn } from "@loom/ui/lib/class-names";
import { LoaderCircle, TriangleAlert } from "lucide-react";
import { use, useState, type ReactNode } from "react";
import { AskClaude } from "../pages/page-chat.ts";
import { canRunBlocks } from "./can-run.ts";
import { spinnerAfterMs, stageWordsAfterMs, useAfter } from "../use-after.ts";
import { LockedFrame } from "./locked-frame.tsx";

/** The rows a block draws, where it draws any. */
interface WithRows {
  /** Undefined until they are known. */
  rows?: BlockRows | undefined;
  /** Goes to the page of one of them. */
  openRow?: ((rowId: string) => void) | undefined;
  /** Whether a View has it draw its rows. Elsewhere one that asks for some is told that there are none. */
  hasRows?: boolean;
  /** Why they can't be changed so here, in a sentence; null where they can. */
  whyNot?: ((change: BlockChange) => string | null) | undefined;
  /** Changes them, and says what of it can't be read; undefined where they are only shown. */
  change?: ((change: BlockChange) => string | null) | undefined;
}

export function CustomBlock({
  code,
  title,
  showCode,
  ...withRows
}: {
  code: string | null;
  title: string;
  /** Shows the code in the block's place. */
  showCode: () => void;
} & WithRows) {
  const ask = use(AskClaude);
  if (code === null) {
    return <Says act={ask && <AskButton ask={() => ask()} />}>{t("blocks.empty")}</Says>;
  }
  if (!canRunBlocks()) {
    return (
      <Says
        act={
          <Button variant="outline" onClick={showCode}>
            {t("blocks.showCode")}
          </Button>
        }
      >
        {t("blocks.cantRunHere")}
      </Says>
    );
  }
  return <Running key={code} code={code} title={title} {...withRows} />;
}

/** One that has drawn nothing by then may never do. */
const givenUpAfterMs = 6_000;

function Running({
  code,
  title,
  rows,
  openRow,
  hasRows = false,
  whyNot,
  change,
}: { code: string; title: string } & WithRows) {
  const ask = use(AskClaude);
  // The first says most: what comes after it often follows from it.
  const [trouble, setTrouble] = useState<string | null>(null);
  const [heard] = useState(() => ({ words, line }: Extract<FromBlock, { type: "trouble" }>) => {
    const where = line === undefined ? words : t("blocks.atLine", { words, line });
    setTrouble((first) => first ?? where);
  });
  const [drew, setDrew] = useState(false);
  // One that has nothing left to draw drew all the same.
  const [measured] = useState(() => (height: number) => setDrew((before) => before || height > 0));
  const [wantsRows, setWantsRows] = useState(false);
  const isWithout = wantsRows && !hasRows;
  // It waits for them as long as Loom does.
  const waits = wantsRows && hasRows && !rows;
  // Loom says of a View without rows that it has none.
  const hasNone = rows?.rows.length === 0;
  const nothingYet = !drew && trouble === null && !isWithout && !waits && !hasNone;
  const gaveUp = useAfter(nothingYet, givenUpAfterMs);
  return (
    <div className={cn("flex flex-col gap-3", nothingYet && "min-h-24")}>
      {trouble !== null && (
        <Failed act={ask && <AskButton ask={() => ask(trouble)} />}>
          {t("blocks.trouble")}{" "}
          <span className="text-muted-foreground wrap-anywhere">{trouble}</span>
        </Failed>
      )}
      {isWithout && <Says>{t("blocks.noView")}</Says>}
      {gaveUp ? (
        <Failed act={ask && <AskButton ask={() => ask(t("blocks.nothing"))} />}>
          {t("blocks.nothing")}
        </Failed>
      ) : (
        <Starting waits={nothingYet} />
      )}
      <LockedFrame
        code={code}
        title={title}
        rows={rows}
        onTrouble={heard}
        onHeight={measured}
        onWantsRows={() => setWantsRows(true)}
        onOpen={openRow}
        onChange={(asked, pressed) => {
          if (!change) return void toast(t("blocks.onlyShows"), { id: "block" });
          // A press can't help where there is another reason.
          const why = whyNot?.(asked) ?? (pressed ? null : t("blocks.notPressed"));
          if (why !== null) return void toast(why, { id: "block" });
          const unread = change(asked);
          if (unread !== null) heard({ type: "trouble", words: unread });
        }}
      />
    </div>
  );
}

/** Before a block draws: a spinner, and words once it takes long. */
export function Starting({ waits }: { waits: boolean }) {
  const takesLong = useAfter(waits, spinnerAfterMs);
  const takesLonger = useAfter(waits, stageWordsAfterMs);
  if (!takesLong) return null;
  return (
    <p role="status" className="flex items-center gap-2 text-row text-muted-foreground">
      <LoaderCircle aria-hidden className="size-4 animate-spin" />
      {takesLonger && t("blocks.starting")}
    </p>
  );
}

export const Failed = (props: { children: ReactNode; act?: ReactNode }) => (
  <Says
    sign={
      <TriangleAlert aria-hidden className="mt-0.75 size-3.5 shrink-0 text-needs-you-foreground" />
    }
    {...props}
  />
);

export const AskButton = ({ ask }: { ask: () => void }) => (
  <Button variant="outline" onClick={ask}>
    {t("blocks.askClaude")}
  </Button>
);

/** What Loom says of a block, on a card in its place or over it. */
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
