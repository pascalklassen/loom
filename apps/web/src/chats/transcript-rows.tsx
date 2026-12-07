// One Transcript row on screen. Each row reads only its own key in the
// transcript store, so a streamed delta re-renders the row it grows and
// nothing else.

import { cn } from "@loom/ui/lib/class-names";
import {
  CircleAlert,
  CircleCheck,
  CircleSlash,
  CircleX,
  Hand,
  LoaderCircle,
  MessageCircleQuestion,
  Wrench,
} from "lucide-react";
import { Markdown } from "../code/markdown.tsx";
import { EditDiff } from "./edit-diff.tsx";
import type { TranscriptRow } from "./transcript.ts";
import { useTranscriptRow } from "./transcript-store.ts";

export function TranscriptRowView({ sessionId, rowId }: { sessionId: string; rowId: string }) {
  const row = useTranscriptRow(sessionId, rowId);
  if (!row) return null;
  return <Row row={row} />;
}

export function Row({ row }: { row: TranscriptRow }) {
  switch (row.kind) {
    case "user":
      return (
        <div className="ml-auto max-w-[85%] rounded-lg bg-muted px-3 py-2 text-sm whitespace-pre-wrap">
          {row.text}
        </div>
      );
    case "text":
      if (row.thinking) {
        return (
          <p className="text-sm whitespace-pre-wrap text-muted-foreground italic">{row.text}</p>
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
      return <WaitingCard row={row} />;
    case "turn-end":
      return <TurnEnd row={row} />;
    case "notice":
      return (
        <p
          className={cn(
            "flex items-start gap-2 text-sm",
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

function ToolCard({ row }: { row: Extract<TranscriptRow, { kind: "tool" }> }) {
  const subject = toolSubject(row.input);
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
      className={cn("flex flex-col gap-2 rounded-lg border bg-card p-3", row.parentId && "ml-6")}
    >
      <header className="flex items-center gap-2 text-row">
        <Wrench className="size-4 shrink-0 text-muted-foreground" />
        <span className="font-medium">{row.name}</span>
        {subject && (
          <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground">{subject}</span>
        )}
        <span className="ml-auto">{status}</span>
      </header>
      {row.edits?.map((edit, index) => (
        <EditDiff key={index} edit={edit} />
      ))}
      {row.result && (row.result.isError || !row.edits) && row.result.output && (
        <details className="text-row">
          <summary className="cursor-pointer text-muted-foreground">
            {row.result.isError ? "Error" : "Output"}
          </summary>
          <pre
            className={cn(
              "mt-2 max-h-64 overflow-auto rounded-md bg-muted p-2 font-mono whitespace-pre-wrap",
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

function WaitingCard({ row }: { row: Extract<TranscriptRow, { kind: "waiting" }> }) {
  const { point } = row;
  const heading = point.kind === "approval" ? point.title : "A question for you";
  return (
    <section
      aria-label={point.kind === "approval" ? "Approval" : "Question"}
      className={cn(
        "flex flex-col gap-2 rounded-lg border p-3 text-sm",
        row.withdrawn ? "text-muted-foreground" : "border-primary",
      )}
    >
      <header className="flex items-center gap-2 font-medium">
        {point.kind === "approval" ? (
          <Hand className="size-4 shrink-0" />
        ) : (
          <MessageCircleQuestion className="size-4 shrink-0" />
        )}
        <span className="min-w-0 truncate">{heading}</span>
      </header>
      {point.kind === "question" &&
        point.questions.map((question) => (
          <div key={question.question} className="flex flex-col gap-1">
            <p>{question.question}</p>
            <ul className="flex flex-wrap gap-2 text-row text-muted-foreground">
              {question.options.map((option) => (
                <li key={option.label} className="rounded-md border px-2 py-0.5">
                  {option.label}
                </li>
              ))}
            </ul>
          </div>
        ))}
      <p className="text-row text-muted-foreground">
        {row.withdrawn ? "No longer waiting: the turn ended." : "Waiting for you."}
      </p>
    </section>
  );
}

function TurnEnd({ row }: { row: Extract<TranscriptRow, { kind: "turn-end" }> }) {
  if (row.verdict === "failure") {
    return (
      <p className="flex items-start gap-2 text-sm text-destructive">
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
