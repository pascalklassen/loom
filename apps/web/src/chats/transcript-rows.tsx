// One Transcript row on screen. Each row reads only its own key in the
// transcript store, so a streamed delta re-renders the row it grows and
// nothing else.

import { Sentence } from "./tool-line.tsx";
import { slot } from "../filled.tsx";
import type { WaitingPoint } from "@loom/contract";
import { t } from "@loom/language";
import { cn } from "@loom/ui/lib/class-names";
import {
  CircleAlert,
  CircleSlash,
  CircleX,
  Hand,
  Image as ImageIcon,
  MessageCircleQuestion,
  Paperclip,
  TextSelect,
} from "lucide-react";
import type { ReactNode } from "react";
import { Markdown } from "../code/markdown.tsx";
import { notText } from "../find/drawn-text.ts";
import { ChangedInTurn } from "./changed-files.tsx";
import { SentMention } from "./mention-view.tsx";
import { MessageAttachments } from "./message-attachments.tsx";
import { ThoughtLine } from "./step-stretch.tsx";
import { ToolLine } from "./tool-line.tsx";
import type { TranscriptRow } from "./transcript.ts";
import { SettledApproval, WaitingCard } from "./waiting-card.tsx";
import { useTranscriptRow } from "./transcript-store.ts";

/** What went with a message, under its words. */
const alongLook = "mt-1 flex items-center gap-1 text-2xs text-muted-foreground";

interface HowItStands {
  /** The newest step of a turn that runs. */
  live?: boolean | undefined;
  /** One of several steps that a line folds open to. */
  amongSteps?: boolean | undefined;
}

export function TranscriptRowView({
  sessionId,
  rowId,
  ...how
}: HowItStands & { sessionId: string; rowId: string }) {
  const row = useTranscriptRow(sessionId, rowId);
  if (!row) return null;
  return <Row sessionId={sessionId} row={row} {...how} />;
}

function Row({
  sessionId,
  row,
  live,
  amongSteps,
}: HowItStands & { sessionId: string; row: TranscriptRow }) {
  switch (row.kind) {
    case "user":
      return <PersonsMessage row={row} />;
    case "text":
      if (row.thinking) return <ThoughtLine row={row} live={live} />;
      return (
        <div data-streaming={row.streaming || undefined} className="py-1.5 wrap-anywhere">
          <Markdown text={row.text} />
        </div>
      );
    case "tool":
      return <ToolLine row={row} live={live} />;
    case "changes":
      return <ChangedInTurn sessionId={sessionId} row={row} />;
    case "waiting":
      // While it is open, the card waits above the composer (thread-view.tsx),
      // where nothing the Transcript draws can move it; here it is named only.
      // Over, a question's card is the Transcript's record of it, and an approval's is a line.
      if (!row.answered && !row.withdrawn) {
        return <OpenWaitingNote sessionId={sessionId} row={row} />;
      }
      return row.point.kind === "approval" ? (
        <SettledApproval sessionId={sessionId} row={row} amongSteps={amongSteps} />
      ) : (
        <div className="py-1.5">
          <WaitingCard sessionId={sessionId} row={row} />
        </div>
      );
    case "turn-end":
      return <TurnEnd row={row} />;
    case "notice":
      return (
        <p
          className={cn(
            "flex items-start gap-2 py-1.5 text-row",
            row.level === "error" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          <span>{row.text}</span>
        </p>
      );
  }
}

/** The person's message, with the Pages in its sentences, and under it what went along. */
function PersonsMessage({ row }: { row: Extract<TranscriptRow, { kind: "user" }> }) {
  const { text, attachments, images, files, mentions = [], passages = [], sourceChanged } = row;
  const sentence: ReactNode[] = [];
  let end = 0;
  for (const { pageId, at } of mentions) {
    if (!at) continue;
    sentence.push(
      text.slice(end, at.from),
      <SentMention key={at.from} id={pageId} name={text.slice(at.from, at.to)} />,
    );
    end = at.to;
  }
  sentence.push(text.slice(end));
  const beside = mentions.filter(({ at }) => !at);
  return (
    <div className="mt-4 mb-2 ml-auto max-w-[min(80%,52rem)] rounded-2xl bg-card px-3.5 py-2 text-chat wrap-anywhere whitespace-pre-wrap text-strong">
      <MessageAttachments attachments={attachments} />
      {sentence}
      {beside.map(({ pageId, title }) => (
        <p key={pageId} {...notText} className={alongLook}>
          <SentMention id={pageId} name={title} beside />
        </p>
      ))}
      {passages.map(({ pageId, words }) => (
        <p key={`${pageId} ${words}`} {...notText} className={alongLook}>
          <TextSelect aria-hidden className="mt-0.5 size-3 shrink-0" />
          <span className="line-clamp-2">{t("common.quoted", { title: words })}</span>
        </p>
      ))}
      {sourceChanged && (
        <p {...notText} className={alongLook}>
          <Sentence text={t("chats.said.changedIn", { page: slot })}>
            <SentMention id={sourceChanged.pageId} name={sourceChanged.title} beside />
          </Sentence>
        </p>
      )}
      {images.length > 0 && (
        <p {...notText} className={alongLook}>
          <ImageIcon aria-hidden className="size-3 shrink-0" />
          {t("chats.said.images", { count: images.length, names: images.join(", ") })}
        </p>
      )}
      {files.length > 0 && (
        <p {...notText} className={alongLook}>
          <Paperclip aria-hidden className="size-3 shrink-0" />
          {t("chats.said.along", { count: files.length, names: files.join(", ") })}
        </p>
      )}
    </div>
  );
}

function TurnEnd({ row }: { row: Extract<TranscriptRow, { kind: "turn-end" }> }) {
  if (row.verdict === "failure") {
    return (
      <div className="flex items-start gap-2 py-1.5 text-row">
        <CircleX aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
        <p className="min-w-0">
          <span className="text-destructive">
            {row.error
              ? t("chats.said.turnFailedWhy", { why: row.error })
              : t("chats.said.turnFailed")}
          </span>
          <span className="block text-muted-foreground">{t("chats.said.goOn")}</span>
        </p>
      </div>
    );
  }
  return (
    <p className="flex items-center gap-2 py-1.5 text-row text-muted-foreground">
      <CircleSlash className="size-4 shrink-0" />
      {t(row.verdict === "cancelled" ? "chats.said.stopped" : "chats.said.loomStopped")}
    </p>
  );
}

/** What waits, in a few words. */
function nameOf(point: WaitingPoint): string {
  if (point.kind === "question") return t("chats.answer.forYou");
  return point.input.plan ? t("chats.said.aPlan") : point.title;
}

/**
 * An open Waiting point's place in the Transcript; its card waits above the
 * composer. One about a tool call has none of its own: the call's line says it.
 */
function OpenWaitingNote({
  sessionId,
  row: { point },
}: {
  sessionId: string;
  row: Extract<TranscriptRow, { kind: "waiting" }>;
}) {
  const call = useTranscriptRow(sessionId, point.toolCallId ?? "");
  if (call) return null;
  const Icon = point.kind === "approval" ? Hand : MessageCircleQuestion;
  return (
    <p className="flex items-start gap-2 py-1.5 text-row text-muted-foreground">
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0">{t("chats.said.waits", { what: nameOf(point) })}</span>
    </p>
  );
}
