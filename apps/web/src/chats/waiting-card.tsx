// A Waiting point as a card the person answers. Every client shows the same
// card; the first answer wins on the server, and the card then says which
// answer and where it came from. A later answer is refused with a toast.
// Nothing times out.

import type { ApprovalWaitingPoint, QuestionWaitingPoint, WaitingAnswer } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { Input } from "@loom/ui/components/input";
import { toast } from "@loom/ui/components/sonner";
import { cn } from "@loom/ui/lib/class-names";
import { useMutation } from "@tanstack/react-query";
import { Hand, MessageCircleQuestion } from "lucide-react";
import { useState } from "react";
import { host } from "../host.ts";
import { orpc } from "../rpc/client.ts";
import type { TranscriptRow } from "./transcript.ts";

type WaitingRow = Extract<TranscriptRow, { kind: "waiting" }>;

const where = { desktop: "on the desktop", browser: "in a browser" } as const;

/** The server's answer on the wire: CONFLICT means someone answered first. */
function errorCode(error: unknown): string | undefined {
  return (error as { code?: string } | null)?.code;
}

function useAnswer() {
  return useMutation({
    ...orpc.session.answer.mutationOptions(),
    onError: (error) =>
      toast.error(
        errorCode(error) === "CONFLICT"
          ? `Not sent: ${(error as Error).message}`
          : "Couldn't send the answer",
      ),
  });
}

export function WaitingCard({
  sessionId,
  row,
  of,
}: {
  sessionId: string;
  row: WaitingRow;
  /**
   * The Session's title, where cards of several Sessions show together (the
   * Needs-you inbox beside a thread): each card's region is then named apart.
   */
  of?: string;
}) {
  const { point } = row;
  const open = !row.answered && !row.withdrawn;
  const kind = point.kind === "approval" ? "Approval" : "Question";
  return (
    <section
      aria-label={of ? `${kind} for ${of}` : kind}
      className={cn(
        "flex flex-col gap-3 rounded-xl p-3 text-row",
        open ? "bg-needs-you" : "border text-muted-foreground",
      )}
    >
      <header className="flex items-center gap-2 font-medium text-foreground">
        {point.kind === "approval" ? (
          <Hand className="size-4 shrink-0" />
        ) : (
          <MessageCircleQuestion className="size-4 shrink-0" />
        )}
        <span className="min-w-0 truncate">
          {point.kind === "approval" ? point.title : "A question for you"}
        </span>
      </header>
      {point.kind === "approval" ? (
        <ApprovalBody sessionId={sessionId} point={point} open={open} />
      ) : (
        <QuestionBody sessionId={sessionId} point={point} open={open} />
      )}
      <Outcome row={row} />
    </section>
  );
}

function Outcome({ row }: { row: WaitingRow }) {
  if (row.answered) {
    return (
      <p role="status" className="text-row text-muted-foreground">
        {describeAnswer(row)} Answered {where[row.answered.by]}.
      </p>
    );
  }
  if (row.withdrawn) {
    return (
      <p role="status" className="text-row text-muted-foreground">
        {row.withdrawn === "turn-ended"
          ? "No longer waiting: the turn ended."
          : "No longer waiting: the agent stopped. It asks again when resumed."}
      </p>
    );
  }
  return null;
}

function describeAnswer(row: WaitingRow): string {
  const answer = row.answered?.answer;
  if (!answer) return "";
  if (answer.kind === "answers") return `${Object.values(answer.answers).join("; ")}.`;
  const option =
    row.point.kind === "approval"
      ? row.point.options.find((candidate) => candidate.id === answer.optionId)
      : undefined;
  const label = option?.label ?? answer.optionId;
  return answer.feedback ? `${label}: “${answer.feedback}”.` : `${label}.`;
}

function ApprovalBody({
  sessionId,
  point,
  open,
}: {
  sessionId: string;
  point: ApprovalWaitingPoint;
  open: boolean;
}) {
  const [note, setNote] = useState("");
  const answer = useAnswer();
  if (!open) return null;
  const send = (optionId: string, rejecting: boolean) => {
    const feedback = rejecting && note.trim() ? note.trim() : undefined;
    const body: WaitingAnswer = { kind: "option", optionId, ...(feedback ? { feedback } : {}) };
    answer.mutate({ sessionId, waitingId: point.id, answer: body, client: host.kind });
  };
  return (
    <div className="flex flex-col gap-2">
      <Input
        aria-label="Note to the agent"
        placeholder="Why not? (optional, sent with Deny)"
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      {/* On a phone the answers stack, each the width of the card. */}
      <div className="flex flex-wrap gap-2 max-sm:flex-col">
        {point.options.map((option) => {
          const rejecting = option.intent.startsWith("reject");
          return (
            <Button
              key={option.id}
              size="answer"
              variant={option.intent === "allow_once" ? "default" : "outline"}
              disabled={answer.isPending}
              onClick={() => send(option.id, rejecting)}
            >
              {option.label}
            </Button>
          );
        })}
      </div>
      {/* The server keeps such an answer in memory only, across a resume but not a restart. */}
      {point.options.some((option) => option.intent.endsWith("_always")) && (
        <p className="text-xs text-muted-foreground">
          “For this Session” holds until Loom restarts.
        </p>
      )}
    </div>
  );
}

function QuestionBody({
  sessionId,
  point,
  open,
}: {
  sessionId: string;
  point: QuestionWaitingPoint;
  open: boolean;
}) {
  const [chosen, setChosen] = useState<Record<string, string[]>>({});
  const [other, setOther] = useState<Record<string, string>>({});
  const answer = useAnswer();

  const answers = Object.fromEntries(
    point.questions.map(({ question }) => {
      const typed = other[question]?.trim();
      return [question, typed || (chosen[question] ?? []).join(", ")];
    }),
  );
  const complete = Object.values(answers).every(Boolean);

  const toggle = (question: string, label: string, multiSelect: boolean) => {
    const current = chosen[question] ?? [];
    const next = current.includes(label)
      ? current.filter((existing) => existing !== label)
      : multiSelect
        ? [...current, label]
        : [label];
    setChosen({ ...chosen, [question]: next });
    setOther({ ...other, [question]: "" });
  };

  return (
    <form
      aria-label="Answer"
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!complete || !open) return;
        answer.mutate({
          sessionId,
          waitingId: point.id,
          answer: { kind: "answers", answers },
          client: host.kind,
        });
      }}
    >
      {point.questions.map((question) => (
        <fieldset key={question.question} className="flex flex-col gap-2" disabled={!open}>
          <legend className="text-foreground">{question.question}</legend>
          {/* Once settled, the outcome line says what was chosen. */}
          {open && (
            <div className="flex flex-wrap gap-2">
              {question.options.map((option) => {
                const selected = chosen[question.question]?.includes(option.label) ?? false;
                return (
                  <Button
                    key={option.label}
                    type="button"
                    size="answer"
                    variant={selected ? "default" : "outline"}
                    aria-pressed={selected}
                    title={option.description}
                    onClick={() => toggle(question.question, option.label, question.multiSelect)}
                  >
                    {option.label}
                  </Button>
                );
              })}
            </div>
          )}
          {open && (
            <Input
              aria-label={`Other answer to: ${question.question}`}
              placeholder="Or write your own"
              value={other[question.question] ?? ""}
              onChange={(event) => setOther({ ...other, [question.question]: event.target.value })}
            />
          )}
        </fieldset>
      ))}
      {open && (
        <div>
          <Button type="submit" size="answer" disabled={!complete || answer.isPending}>
            Answer
          </Button>
        </div>
      )}
    </form>
  );
}
