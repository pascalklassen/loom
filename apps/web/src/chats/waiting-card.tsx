// A Waiting point as a card the person answers. Every client shows the same
// card; the first answer wins on the server, and the card then says which
// answer and where it came from. A later answer is refused with a toast.
// Nothing times out. An approval shows the whole of what it is about: the change
// to a file, the command, the plan.

import {
  loomToolOf,
  type ApprovalWaitingPoint,
  type QuestionWaitingPoint,
  type ToolEdit,
  type WaitingAnswer,
} from "@loom/contract";
import { inEnglish, t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Input } from "@loom/ui/components/input";
import { cn } from "@loom/ui/lib/class-names";
import { useMutation } from "@tanstack/react-query";
import { Hand, MessageCircleQuestion } from "lucide-react";
import { useRef, useState } from "react";
import { Markdown } from "../code/markdown.tsx";
import { sayWithReason } from "../failure.ts";
import { isText, notText } from "../find/drawn-text.ts";
import { host } from "../host.ts";
import { orpc } from "../rpc/client.ts";
import { AskedOfPages, askingAbout } from "./asked-of-pages.tsx";
import { useCheckoutPath } from "./checkout-path.ts";
import { EditDiff, LineCounts } from "./edit-diff.tsx";
import { answeredWhere, answersOf } from "./message-text.ts";
import { Output } from "./tool-line.tsx";
import type { TranscriptRow } from "./transcript.ts";
import { useTranscriptRow } from "./transcript-store.ts";

type WaitingRow = Extract<TranscriptRow, { kind: "waiting" }>;

function useAnswer(onAnswered?: () => void) {
  return useMutation({
    ...orpc.session.answer.mutationOptions(),
    onSuccess: () => onAnswered?.(),
    onError: (error) => sayWithReason(t("chats.failed.answer"), error),
  });
}

/** The cards in `root` that still wait, in the order they stand. Each takes the focus from a script. */
export function openCards(root: HTMLElement | null): HTMLElement[] {
  return [...(root?.querySelectorAll<HTMLElement>("[data-row][data-open]") ?? [])];
}

export function WaitingCard({
  sessionId,
  row,
  of,
  onAnswered,
}: {
  sessionId: string;
  row: WaitingRow;
  /** The person's answer here was taken: the card goes now, or has gone. */
  onAnswered?: (card: HTMLElement | null) => void;
  /**
   * The Session's title, where cards of several Sessions show together (the
   * Inbox beside a chat): each card's region is then named apart.
   */
  of?: string;
}) {
  const { point } = row;
  const open = !row.answered && !row.withdrawn;
  const { kind } = point;
  const Icon = point.kind === "approval" ? Hand : MessageCircleQuestion;
  const { edits } = useCallOf(sessionId, row);
  const heading = useHeading(row, edits);
  const card = useRef<HTMLElement>(null);
  const answered = () => onAnswered?.(card.current);
  return (
    <section
      ref={card}
      data-row={row.id}
      data-open={open || undefined}
      tabIndex={open ? -1 : undefined}
      aria-label={of ? t(`chats.answer.${kind}For`, { chat: of }) : t(`chats.answer.${kind}`)}
      className={cn(
        "flex flex-col gap-2.5 rounded-xl px-3.5 py-3 text-row outline-none focus-visible:ring-2 focus-visible:ring-ring",
        open
          ? "animate-in bg-needs-you text-strong duration-200 fade-in-0 slide-in-from-bottom-2"
          : "border text-muted-foreground",
      )}
    >
      <header {...notText} className="flex items-center gap-2">
        <Icon aria-hidden className="size-4 shrink-0" />
        <span
          title={heading}
          className={cn("min-w-0 truncate", open ? "font-medium" : "text-foreground")}
        >
          {heading}
        </span>
      </header>
      {point.kind === "approval" ? (
        open && (
          <>
            <Asked point={point} edits={edits} />
            <ApprovalAnswers sessionId={sessionId} point={point} onAnswered={answered} />
          </>
        )
      ) : (
        <QuestionBody sessionId={sessionId} point={point} open={open} onAnswered={answered} />
      )}
      <Outcome row={row} />
    </section>
  );
}

/** The tool call it is about, while the Transcript has it, and the edit it asks for. */
function useCallOf(sessionId: string, { point }: WaitingRow) {
  const call = useTranscriptRow(sessionId, point.toolCallId ?? "");
  const edits = call?.kind === "tool" && call.edits?.length ? call.edits : null;
  return { call, edits };
}

/**
 * An approval that is over, in the Transcript: one quiet line with the answer it got. It
 * stands under the call it was about, and names that only once the call is gone.
 */
export function SettledApproval({
  sessionId,
  row,
  amongSteps = false,
}: {
  sessionId: string;
  row: WaitingRow;
  /** Others may stand beside it: its region is then named by what it was about. */
  amongSteps?: boolean | undefined;
}) {
  const { call, edits } = useCallOf(sessionId, row);
  const heading = useHeading(row, edits);
  return (
    <section
      aria-label={
        amongSteps
          ? t("chats.answer.approvalFor", {
              chat: row.point.kind === "approval" ? row.point.title : heading,
            })
          : t("chats.answer.approval")
      }
      className={cn(
        "flex max-w-208 items-start gap-2 py-1 text-row text-muted-foreground",
        call && "pl-6",
      )}
    >
      <Hand aria-hidden className="mt-0.5 size-4 shrink-0" />
      {!call && (
        <span {...notText} title={heading} className="min-w-0 truncate text-foreground">
          {heading}
        </span>
      )}
      {/* The answer is there to be read whole, so what it was about gives way. */}
      <div className={cn("wrap-anywhere", call ? "min-w-0" : "max-w-2/3 shrink-0")}>
        <Outcome row={row} />
      </div>
    </section>
  );
}

const text = (value: unknown): string | null => (typeof value === "string" && value ? value : null);

/** One line for what waits. A settled approval names its file or command, since the card no longer shows it. */
function useHeading({ point, answered, withdrawn }: WaitingRow, edits: ToolEdit[] | null): string {
  const path = edits?.[0]?.path ?? null;
  const inCheckout = useCheckoutPath(path);
  if (point.kind === "question") return t("chats.answer.forYou");
  if (answered || withdrawn) {
    return path ? `${point.toolName}: ${inCheckout ?? path}` : point.title;
  }
  if (path) return t("chats.answer.edit");
  if (text(point.input.plan)) return t("chats.answer.goAhead");
  if (text(point.input.command)) return t("chats.answer.run");
  if (websiteOf(point)) return t("chats.answer.openSite");
  if (wordsForTheWeb(point)) return t("chats.answer.searchWeb");
  const loomTool = loomToolOf(point.toolName);
  if (loomTool) return askingAbout(loomTool, point.input);
  return point.title;
}

/** The address Claude asks to open, or the words it would search the web for. */
const websiteOf = ({ toolName, input }: ApprovalWaitingPoint) =>
  toolName === "WebFetch" ? text(input.url) : null;
const wordsForTheWeb = ({ toolName, input }: ApprovalWaitingPoint) =>
  toolName === "WebSearch" ? text(input.query) : null;

/** What an approval is about, whole: nobody should allow what they can't see. */
function Asked({ point, edits }: { point: ApprovalWaitingPoint; edits: ToolEdit[] | null }) {
  const command = text(point.input.command);
  const plan = text(point.input.plan);
  const path = edits?.[0]?.path ?? null;
  const inCheckout = useCheckoutPath(path);
  if (edits) {
    return (
      <>
        <p className="flex items-center gap-2">
          <span title={path ?? undefined} className="min-w-0 truncate font-mono text-code">
            {inCheckout ?? path}
          </span>
          <LineCounts edits={edits} />
        </p>
        <EditDiff edits={edits} className="max-h-56" />
      </>
    );
  }
  if (plan) {
    return (
      <div
        role="region"
        aria-label={t("chats.answer.plan")}
        tabIndex={0}
        className="max-h-72 overflow-auto rounded-lg bg-background px-4 py-3 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Markdown text={plan} />
      </div>
    );
  }
  const loomTool = loomToolOf(point.toolName);
  if (loomTool) {
    return <AskedOfPages tool={loomTool} input={point.input} />;
  }
  // An address can carry words out, so all of it shows.
  const web = websiteOf(point) ?? wordsForTheWeb(point);
  if (web) return <p className="font-mono text-code wrap-anywhere">{web}</p>;
  if (!command) return null;
  return (
    <>
      {text(point.input.description) && <p>{text(point.input.description)}</p>}
      <Output label={t("chats.call.command")} text={command} />
    </>
  );
}

function Outcome({ row }: { row: WaitingRow }) {
  if (row.answered) {
    return (
      <p role="status" className="text-row text-muted-foreground">
        {describeAnswer(row)} {answeredWhere(row.answered.by)}
      </p>
    );
  }
  if (row.withdrawn) {
    return (
      <p {...notText} role="status" className="text-row text-muted-foreground">
        {t(row.withdrawn === "turn-ended" ? "chats.answer.turnEnded" : "chats.answer.agentStopped")}
      </p>
    );
  }
  return null;
}

const optionNames = ["allow", "allowAlways", "allowCommand", "deny", "denyAlways"] as const;

/** What the server offers has an English name, by which it is known here. */
function nameOfOption({ label }: { label: string }): string {
  const name = optionNames.find((each) => inEnglish(`chats.answer.options.${each}`) === label);
  return name ? t(`chats.answer.options.${name}`) : label;
}

function describeAnswer(row: WaitingRow): string {
  const answer = row.answered?.answer;
  if (!answer) return "";
  if (answer.kind === "answers") return answersOf(row);
  const option =
    row.point.kind === "approval"
      ? row.point.options.find((candidate) => candidate.id === answer.optionId)
      : undefined;
  const label = option ? nameOfOption(option) : answer.optionId;
  if (!answer.feedback) return `${label}.`;
  // A reason that is a sentence ends by itself.
  const end = /[.!?…]\s*$/.test(answer.feedback) ? "" : ".";
  return `${label}: ${t("common.quoted", { title: answer.feedback })}${end}`;
}

function ApprovalAnswers({
  sessionId,
  point,
  onAnswered,
}: {
  sessionId: string;
  point: ApprovalWaitingPoint;
  onAnswered?: () => void;
}) {
  const [note, setNote] = useState("");
  const answer = useAnswer(onAnswered);
  const send = (optionId: string, rejecting: boolean) => {
    const feedback = rejecting && note.trim() ? note.trim() : undefined;
    const body: WaitingAnswer = { kind: "option", optionId, ...(feedback ? { feedback } : {}) };
    answer.mutate({ sessionId, waitingId: point.id, answer: body, client: host.kind });
  };
  return (
    <div className="flex flex-col gap-2.5">
      <Input
        aria-label={t("chats.answer.note")}
        placeholder={t("chats.answer.reason")}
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
              size="sm"
              variant={option.intent === "allow_once" ? "default" : "outline"}
              disabled={answer.isPending}
              onClick={() => send(option.id, rejecting)}
            >
              {nameOfOption(option)}
            </Button>
          );
        })}
      </div>
      {/* The server keeps such an answer in memory only, across a resume but not a restart. */}
      {point.options.some((option) => option.intent.endsWith("_always")) && (
        <p {...notText} className="text-xs">
          {t("chats.answer.holds")}
        </p>
      )}
    </div>
  );
}

function QuestionBody({
  sessionId,
  point,
  open,
  onAnswered,
}: {
  sessionId: string;
  point: QuestionWaitingPoint;
  open: boolean;
  onAnswered?: () => void;
}) {
  const [chosen, setChosen] = useState<Record<string, string[]>>({});
  const [other, setOther] = useState<Record<string, string>>({});
  const answer = useAnswer(onAnswered);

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
      aria-label={t("chats.answer.send")}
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
        <fieldset
          key={question.question}
          className="flex flex-col gap-2"
          disabled={!open || answer.isPending}
        >
          <legend className="mb-2 max-w-208 text-foreground">{question.question}</legend>
          {/* Once settled, the outcome line says what was chosen. */}
          {open && (
            <div className="flex flex-wrap gap-2">
              {question.options.map((option) => {
                const selected = chosen[question.question]?.includes(option.label) ?? false;
                return (
                  <Button
                    key={option.label}
                    {...isText}
                    type="button"
                    size="sm"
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
              aria-label={t("chats.answer.other", { question: question.question })}
              placeholder={t("chats.answer.ownWords")}
              value={other[question.question] ?? ""}
              onChange={(event) => setOther({ ...other, [question.question]: event.target.value })}
            />
          )}
        </fieldset>
      ))}
      {open && (
        <div>
          <Button type="submit" size="sm" disabled={!complete || answer.isPending}>
            {t("chats.answer.send")}
          </Button>
        </div>
      )}
    </form>
  );
}
