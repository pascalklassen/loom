// A stretch of Claude's steps in the chat, as one line. While Claude is at it, the line is
// the step it is at, so a long turn changes a line and doesn't grow by one for each step.
// Afterwards it says what they came to: "Read 3 files and ran 2 commands". Folded open, it
// has every step under it, each a line of its own, and what Claude thought among them.

import { t } from "@loom/language";
import { ListTree, Sparkles } from "lucide-react";
import { useFold } from "./folds.ts";
import {
  currentStep,
  gistOf,
  sayStretch,
  stepsIn,
  type Block,
  type ThoughtRow,
  type ToolRow,
} from "./steps.ts";
import { LineFrame, ToolSaid, WorkingIcon } from "./tool-line.tsx";
import type { TranscriptRow } from "./transcript.ts";
import { useTranscriptRows } from "./transcript-store.ts";
import { TranscriptRowView } from "./transcript-rows.tsx";

interface StretchProps {
  sessionId: string;
  block: Block;
  /** Claude is at it. */
  live: boolean;
}

export function StepStretch({ sessionId, block, live }: StretchProps) {
  const rows = useTranscriptRows(sessionId, block.rows);
  // One step, with its approval if it had one, says more than a sum of it.
  if (stepsIn(rows).length <= 1 && rows.length <= 2) {
    return <Steps sessionId={sessionId} block={block} live={live} />;
  }
  return <Stretch sessionId={sessionId} block={block} live={live} rows={rows} />;
}

const Steps = ({ sessionId, block, live, several }: StretchProps & { several?: boolean }) =>
  block.rows.map((rowId) => (
    <div key={rowId} data-row={rowId} className="flex w-full flex-col">
      <TranscriptRowView sessionId={sessionId} rowId={rowId} live={live} amongSteps={several} />
    </div>
  ));

function Stretch({
  sessionId,
  block,
  live,
  rows,
}: StretchProps & { rows: readonly TranscriptRow[] }) {
  const fold = useFold(block.id, block.rows);
  const steps = stepsIn(rows);
  const now = currentStep(steps);
  const asks = now?.kind === "tool" && now.asks && !now.result;
  /** Its own line says that it runs. */
  const runs = now?.kind === "tool" ? !now.result : now?.streaming;
  return (
    <LineFrame
      fold={fold}
      folds
      line={
        now && (live || asks) && !fold.open ? (
          <>
            <StepSaid row={now} />
            <span className="ml-auto shrink-0 text-2xs">
              {t("chats.steps.soFar", { count: steps.length })}
            </span>
          </>
        ) : (
          <StretchSaid rows={rows} live={live && !runs} />
        )
      }
    >
      <div className="flex w-full flex-col pl-6">
        <Steps sessionId={sessionId} block={block} live={false} several />
      </div>
    </LineFrame>
  );
}

const StepSaid = ({ row }: { row: ToolRow | ThoughtRow }) =>
  row.kind === "tool" ? <ToolSaid row={row} live /> : <ThoughtSaid row={row} live />;

function StretchSaid({ rows, live }: { rows: readonly TranscriptRow[]; live: boolean }) {
  const { did, failed, cutOff } = sayStretch(rows);
  return (
    <>
      {live ? <WorkingIcon /> : <ListTree aria-hidden className="size-4 shrink-0" />}
      <span className="min-w-0 truncate">{did}</span>
      {failed > 0 && (
        <span className="shrink-0 text-2xs">{t("chats.steps.failed", { count: failed })}</span>
      )}
      {cutOff > 0 && (
        <span className="shrink-0 text-2xs">{t("chats.steps.cutOff", { count: cutOff })}</span>
      )}
    </>
  );
}

interface ThoughtProps {
  row: ThoughtRow;
  live?: boolean | undefined;
}

function ThoughtSaid({ row, live }: ThoughtProps) {
  const thinks = live || row.streaming;
  return (
    <>
      {thinks ? <WorkingIcon /> : <Sparkles aria-hidden className="size-4 shrink-0" />}
      <span className="shrink-0">{t(`chats.steps.${thinks ? "thinking" : "thought"}`)}</span>
      <span className="min-w-0 truncate text-foreground">{gistOf(row)}</span>
    </>
  );
}

/** What Claude thought: its first words in a line, and all of it behind that. */
export function ThoughtLine({ row, live }: ThoughtProps) {
  return (
    <LineFrame fold={useFold(row.id)} folds line={<ThoughtSaid row={row} live={live} />}>
      <p className="max-w-208 pl-6 text-row wrap-anywhere whitespace-pre-wrap text-muted-foreground">
        {row.text}
      </p>
    </LineFrame>
  );
}
