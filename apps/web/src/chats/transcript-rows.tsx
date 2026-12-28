// One Transcript row on screen. Each row reads only its own key in the
// transcript store, so a streamed delta re-renders the row it grows and
// nothing else.

import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { useRouter } from "@tanstack/react-router";
import {
  CircleAlert,
  CircleCheck,
  CircleSlash,
  CircleX,
  FileDiff,
  Hand,
  Image as ImageIcon,
  MessageCircleQuestion,
  LoaderCircle,
  Wrench,
} from "lucide-react";
import { Markdown } from "../code/markdown.tsx";
import { openTab } from "../workbench/open-tab.ts";
import { fileTabOf, panelId } from "../workbench/panel-kinds.ts";
import { useCheckoutPath } from "./checkout-path.ts";
import { EditDiff } from "./edit-diff.tsx";
import type { TranscriptRow } from "./transcript.ts";
import { WaitingCard } from "./waiting-card.tsx";
import { useTranscriptRow } from "./transcript-store.ts";

export function TranscriptRowView({ sessionId, rowId }: { sessionId: string; rowId: string }) {
  const row = useTranscriptRow(sessionId, rowId);
  if (!row) return null;
  return <Row sessionId={sessionId} row={row} />;
}

export function Row({ sessionId, row }: { sessionId: string; row: TranscriptRow }) {
  switch (row.kind) {
    case "user":
      return (
        <div className="ml-auto max-w-[85%] rounded-2xl bg-card px-3.5 py-2 text-chat whitespace-pre-wrap text-card-foreground">
          {row.text}
          {row.images.length > 0 && (
            <p className="mt-1 flex items-center gap-1 text-2xs text-muted-foreground">
              <ImageIcon aria-hidden className="size-3 shrink-0" />
              {row.images.length === 1 ? "Image" : "Images"}: {row.images.join(", ")}
            </p>
          )}
        </div>
      );
    case "text":
      if (row.thinking) {
        return (
          <p className="text-row whitespace-pre-wrap text-muted-foreground italic">{row.text}</p>
        );
      }
      return (
        <div data-streaming={row.streaming || undefined}>
          <Markdown text={row.text} />
        </div>
      );
    case "tool":
      return <ToolCard row={row} />;
    case "waiting":
      // While it is open, the card waits above the composer (thread-view.tsx),
      // where nothing the Transcript draws can move it; here it is named only.
      // Answered or withdrawn, the card is the Transcript's record of it.
      return row.answered || row.withdrawn ? (
        <WaitingCard sessionId={sessionId} row={row} />
      ) : (
        <OpenWaitingNote row={row} />
      );
    case "turn-end":
      return <TurnEnd row={row} />;
    case "notice":
      return (
        <p
          className={cn(
            "flex items-start gap-2 text-row",
            row.level === "error" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          <span>{row.text}</span>
        </p>
      );
  }
}

/** What a tool call acts on, for its one-line heading. */
function toolSubject(input: Record<string, unknown>): string | null {
  for (const key of ["file_path", "command", "path", "pattern", "url", "description"]) {
    const value = input[key];
    if (typeof value === "string" && value) return value;
  }
  return null;
}

/** The file a tool call reads or writes, as it names it. */
function toolFile(row: Extract<TranscriptRow, { kind: "tool" }>): string | null {
  const named = row.input.file_path ?? row.input.notebook_path;
  if (typeof named === "string" && named) return named;
  return row.edits?.[0]?.path ?? null;
}

/**
 * A file the agent touched, opening as a tab in the workbench; an edit also
 * offers the file's diff, so edits in the Transcript link to the file.
 */
function FileLinks({ path, edited }: { path: string; edited: boolean }) {
  const router = useRouter();
  return (
    <>
      <button
        type="button"
        title={`Open ${path}`}
        className="min-w-0 flex-1 truncate text-left font-mono text-link underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11"
        onClick={() => openTab(router, panelId(fileTabOf(path)))}
      >
        {path}
      </button>
      {edited && (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Open the diff of ${path}`}
          title="Open the diff"
          onClick={() => openTab(router, panelId({ kind: "diff", path }))}
        >
          <FileDiff />
        </Button>
      )}
    </>
  );
}

function ToolCard({ row }: { row: Extract<TranscriptRow, { kind: "tool" }> }) {
  const subject = toolSubject(row.input);
  const file = useCheckoutPath(toolFile(row));
  const status = !row.result ? (
    <LoaderCircle aria-label="Running" className="size-4 animate-spin text-muted-foreground" />
  ) : row.result.isError ? (
    <CircleX aria-label="Failed" className="size-4 text-destructive" />
  ) : (
    <CircleCheck aria-label="Done" className="size-4 text-muted-foreground" />
  );
  return (
    <section
      aria-label={`Tool ${row.name}`}
      className={cn("flex flex-col gap-2 rounded-xl border bg-card p-3", row.parentId && "ml-6")}
    >
      <header className="flex items-center gap-2 text-row">
        <Wrench className="size-4 shrink-0 text-muted-foreground" />
        <span className="font-medium">{row.name}</span>
        {file ? (
          <FileLinks path={file} edited={Boolean(row.edits?.length)} />
        ) : (
          subject && (
            <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground">
              {subject}
            </span>
          )
        )}
        <span className="ml-auto">{status}</span>
      </header>
      {row.edits?.map((edit, index) => (
        <EditDiff key={index} edit={edit} />
      ))}
      {row.result && (row.result.isError || !row.edits) && row.result.output && (
        <details className="text-row">
          <summary className="cursor-pointer text-muted-foreground touch:py-3">
            {row.result.isError ? "Error" : "Output"}
          </summary>
          <pre
            className={cn(
              "mt-2 max-h-64 overflow-auto rounded-lg bg-sidebar p-2 font-mono whitespace-pre-wrap",
              row.result.isError && "text-destructive",
            )}
          >
            {row.result.output}
          </pre>
        </details>
      )}
    </section>
  );
}

function TurnEnd({ row }: { row: Extract<TranscriptRow, { kind: "turn-end" }> }) {
  if (row.verdict === "failure") {
    return (
      <p className="flex items-start gap-2 text-row text-destructive">
        <CircleX className="mt-0.5 size-4 shrink-0" />
        <span>The turn failed{row.error ? `: ${row.error}` : "."}</span>
      </p>
    );
  }
  return (
    <p className="flex items-center gap-2 text-row text-muted-foreground">
      <CircleSlash className="size-4 shrink-0" />
      {row.verdict === "cancelled" ? "Stopped." : "Cut off when Loom stopped."}
    </p>
  );
}

/** An open Waiting point's place in the Transcript; its card waits above the composer. */
function OpenWaitingNote({ row }: { row: Extract<TranscriptRow, { kind: "waiting" }> }) {
  const { point } = row;
  const Icon = point.kind === "approval" ? Hand : MessageCircleQuestion;
  return (
    <p className="flex items-start gap-2 text-row text-muted-foreground">
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0">
        {point.kind === "approval" ? point.title : "A question for you"} waits for your answer
        below.
      </span>
    </p>
  );
}
