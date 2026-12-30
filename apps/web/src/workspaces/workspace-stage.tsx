// What keeps a Workspace from its work, as a card at the top of its chat: its
// Worktree is being made, its setup runs or failed, or it couldn't start or be
// closed. It says what happened and holds what can be done about it.

import { workspaceActions, type Workspace } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import { CircleX, LoaderCircle, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { ChatColumn } from "../chats/chat-column.tsx";
import { CodeSpans } from "../code/code-spans.tsx";
import { sayWithReason } from "../failure.ts";
import { orpc } from "../rpc/client.ts";
import { OutputLog } from "./output-log.tsx";
import { askForDialog } from "./workspace-commands.ts";

export function WorkspaceStage({
  workspace,
  setupOutput,
}: {
  workspace: Workspace;
  /** What the running setup printed so far. */
  setupOutput: string;
}) {
  const { state, lastError } = workspace;
  switch (state) {
    case "creating":
      return <Stage title={t("workspaces.stage.making")} />;
    case "setting-up":
      return (
        <Stage title={t("workspaces.stage.setup")}>
          {!workspace.sessionId && (
            <p className="text-muted-foreground">
              {t(
                workspace.firstMessageWaits
                  ? "workspaces.stage.claudeStarts"
                  : "workspaces.stage.noAgentStarts",
              )}
            </p>
          )}
          <Notes workspace={workspace} />
          {setupOutput && (
            <OutputLog label={t("workspaces.stage.setupOutput")} output={setupOutput} short />
          )}
        </Stage>
      );
    case "setup-failed":
      return <SetupFailed workspace={workspace} setupOutput={setupOutput} />;
    case "failed":
      return (
        <Stage failed title={t("workspaces.startFailed")}>
          {lastError && <Reason text={lastError} />}
        </Stage>
      );
    case "close-failed":
      return (
        <Stage failed title={t("workspaces.stage.closeFailed")}>
          {lastError && <Reason text={lastError} />}
          <div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => askForDialog("closing", workspace.id)}
            >
              {t("workspaces.stage.closeAgain")}
            </Button>
          </div>
        </Stage>
      );
    default:
      return lastError ? <Stage failed title={<CodeSpans text={lastError} />} /> : null;
  }
}

function SetupFailed({ workspace, setupOutput }: { workspace: Workspace; setupOutput: string }) {
  const can = workspaceActions(workspace);
  const input = { workspaceId: workspace.id };
  const retry = useMutation({
    ...orpc.workspace.retrySetup.mutationOptions(),
    onError: (error) => sayWithReason(t("workspaces.stage.setupAgainFailed"), error),
  });
  const startAnyway = useMutation({
    ...orpc.workspace.startAnyway.mutationOptions(),
    onError: (error) => sayWithReason(t("workspaces.stage.startFailed"), error),
  });
  const busy = retry.isPending || startAnyway.isPending;
  // The trimmed tail Loom kept, or all of it while this page followed it.
  const output = workspace.setup?.output || setupOutput;
  return (
    <Stage
      failed
      title={<CodeSpans text={workspace.lastError ?? t("workspaces.stage.setupFailed")} />}
    >
      <Notes workspace={workspace} />
      {output && <OutputLog label={t("workspaces.stage.setupOutput")} output={output} short />}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={busy || !can.retrySetup.allowed}
          onClick={() => retry.mutate(input)}
        >
          <RotateCcw />
          {t("workspaces.stage.setupAgain")}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy || !can.startAnyway.allowed}
          onClick={() => startAnyway.mutate(input)}
        >
          {t("workspaces.stage.startAnyway")}
        </Button>
      </div>
    </Stage>
  );
}

function Stage({
  title,
  failed = false,
  children,
}: {
  title: ReactNode;
  /** It went wrong; otherwise it is under way. */
  failed?: boolean;
  children?: ReactNode;
}) {
  return (
    <ChatColumn className="pt-1 pb-2">
      <section
        aria-label={t("things.workspace")}
        className="flex flex-col gap-2.5 rounded-xl border px-3.5 py-3 text-row"
      >
        <p
          role={failed ? "alert" : "status"}
          className="flex items-start gap-2 font-medium text-strong"
        >
          {failed ? (
            <CircleX aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
          ) : (
            <LoaderCircle
              aria-hidden
              className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground"
            />
          )}
          <span className="min-w-0 wrap-anywhere">{title}</span>
        </p>
        {children}
      </section>
    </ChatColumn>
  );
}

function Reason({ text }: { text: string }) {
  return (
    <p className="wrap-anywhere text-muted-foreground">
      <CodeSpans text={text} />
    </p>
  );
}

/** What happened while the Worktree was made, such as the files copied into it. */
export function Notes({ workspace }: { workspace: Workspace }) {
  const notes = workspace.worktree?.notes ?? [];
  if (notes.length === 0) return null;
  return (
    <ul
      aria-label={t("workspaces.stage.notes")}
      className="flex flex-col gap-0.5 text-2xs wrap-anywhere text-muted-foreground"
    >
      {notes.map((note) => (
        <li key={note}>{note}</li>
      ))}
    </ul>
  );
}
