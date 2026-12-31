// A Workspace's whole change, on top of its message box: how many files it
// changed, its Check, and Land. It opens upwards, to the files (each folds its
// diff open in place) or to what the Check printed, and Esc closes it. While
// nothing has changed it is there only for a Check that runs, failed or was
// stopped, without Land, and while the Workspace lands.

import { workspaceActions, type Session, type Workspace } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Fold } from "@loom/ui/components/fold";
import { cn } from "@loom/ui/lib/class-names";
import { useMutation } from "@tanstack/react-query";
import {
  ChevronUp,
  CircleCheck,
  CircleX,
  LoaderCircle,
  Play,
  SendHorizontal,
  Square,
} from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { CheckoutContext } from "../chats/checkout-path.ts";
import { Counts } from "../chats/edit-diff.tsx";
import { useWorkingChat } from "../chats/sessions-query.ts";
import { sayWithReason, withReason } from "../failure.ts";
import { useWholeChange } from "../git/git-query.ts";
import { useProjects } from "../projects/projects-query.ts";
import { orpc } from "../rpc/client.ts";
import { OutputLog } from "./output-log.tsx";
import { WholeChange } from "./whole-change.tsx";
import { withheldWords } from "./withheld.ts";
import { askForDialog } from "./workspace-commands.ts";
import { workspaceStatus } from "./workspace-summary.ts";

type Panel = "files" | "check";
type Run = NonNullable<Workspace["check"]>;

/** Failed Checks whose output the person has closed or sent: they don't open by themselves again. */
const seen = new Set<string>();

/** What shows over the bar: what the person opened or closed, else the output of a Check that failed. */
function usePanel(check: Run | null) {
  const [chosen, setChosen] = useState<{ panel: Panel | null; run?: string | undefined }>();
  // What was chosen of a run says nothing about the next one; reading the files goes on.
  const holds = chosen && (chosen.panel === "files" || chosen.run === check?.id);
  const failed = check?.state === "failed" && !seen.has(check.id);
  const panel = holds ? chosen.panel : failed ? "check" : null;
  const show = (next: Panel | null) => {
    if (check?.state === "failed") seen.add(check.id);
    setChosen({ panel: next, run: check?.id });
  };
  return [panel, show] as const;
}

export function ChangeBar({
  workspace,
  session,
  checkOutput,
}: {
  workspace: Workspace;
  /** The Session the Workspace shows (`workspaceSession`), once the client knows it. */
  session?: Session | undefined;
  /** The running Check's output so far. */
  checkOutput: string;
}) {
  const can = workspaceActions(workspace, session);
  const change = useWholeChange(workspace.id, can.changes.allowed);
  const project = useProjects()?.find(({ id }) => id === workspace.projectId);
  const [panel, show] = usePanel(workspace.check);
  const section = useRef<HTMLElement>(null);
  const toggles = {
    files: useRef<HTMLButtonElement>(null),
    check: useRef<HTMLButtonElement>(null),
  };
  const whyId = useId();
  const files = change.data?.files ?? [];
  const leaving = workspace.state === "closing" || workspace.state === "close-failed";
  const landing = workspace.state === "landing";
  // Without a change there is nothing to land, but what the Check says still counts.
  const landable = files.length > 0 || change.isError || landing;
  const checkSays =
    Boolean(project?.checkCommand) &&
    workspace.check !== null &&
    workspace.check.state !== "passed";
  const shows = !leaving && (landable || checkSays);

  const close = () => {
    if (!panel) return;
    // What held the focus goes; what opened it takes it back.
    if (section.current?.contains(document.activeElement)) toggles[panel].current?.focus();
    show(null);
  };
  useEscape(shows && panel !== null, close);
  if (!shows) return null;

  const base = workspace.worktree?.baseBranch ?? t("workspaces.baseBranch");
  const why = can.land.allowed
    ? null
    : landing
      ? t("workspaces.bar.landingOn", { branch: base })
      : withheldWords("landing", can.land.reason);
  const ready = workspaceStatus(workspace, session);
  return (
    <CheckoutContext value={workspace.worktree?.path ?? null}>
      <section
        ref={section}
        aria-label={t("workspaces.bar.label")}
        className="mx-2 flex flex-col rounded-t-xl border border-b-0 bg-sidebar text-row text-sidebar-foreground sm:mx-3"
      >
        <Fold open={panel === "files" && files.length > 0}>
          <div className="max-h-[45svh] overflow-y-auto border-b p-1.5">
            <WholeChange workspaceId={workspace.id} files={files} />
          </div>
        </Fold>
        <Fold open={panel === "check" && workspace.check !== null}>
          {workspace.check && (
            <div className="max-h-[45svh] overflow-y-auto border-b p-3">
              <CheckResult
                workspace={workspace}
                check={workspace.check}
                liveOutput={checkOutput}
                onSent={close}
              />
            </div>
          )}
        </Fold>
        <div className="flex flex-wrap items-center gap-1 p-1">
          {change.isError ? (
            <p role="alert" className="min-w-0 flex-1 px-2 text-destructive">
              {withReason(t("workspaces.changesReadFailed"), change.error)}
            </p>
          ) : files.length === 0 ? (
            // Until the change is known, or where it can't be read, nothing is said of it.
            change.data && (
              <p className="min-w-0 flex-1 px-2 text-muted-foreground">
                {t("workspaces.bar.none")}
              </p>
            )
          ) : (
            <BarToggle
              ref={toggles.files}
              open={panel === "files"}
              onClick={() => (panel === "files" ? close() : show("files"))}
            >
              <ChevronUp
                aria-hidden
                className={cn(
                  "size-4 shrink-0 transition-transform",
                  panel === "files" && "rotate-180",
                )}
              />
              <span className="font-medium text-strong">
                {t("workspaces.bar.files", { count: files.length })}{" "}
                <span className="max-sm:sr-only">{t("workspaces.bar.changed")}</span>
              </span>
              <Counts
                added={sum(files.map((file) => file.additions))}
                removed={sum(files.map((file) => file.deletions))}
              />
            </BarToggle>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {project?.checkCommand && (
              <CheckControl
                workspace={workspace}
                toggle={toggles.check}
                open={panel === "check"}
                onToggle={() => (panel === "check" ? close() : show("check"))}
                describedBy={why ? whyId : undefined}
              />
            )}
            {landable && (
              <Button
                size="sm"
                variant={
                  ready.kind === "status" && ready.status === "ready" ? "default" : "outline"
                }
                disabled={!can.land.allowed}
                aria-describedby={why ? whyId : undefined}
                onClick={() => askForDialog("landing", workspace.id)}
              >
                {t("workspaces.bar.land")}
              </Button>
            )}
          </div>
        </div>
        {landable && why && (
          <p id={whyId} className="px-3 pb-1.5 text-2xs text-muted-foreground">
            {why}
          </p>
        )}
      </section>
    </CheckoutContext>
  );
}

const sum = (numbers: readonly number[]) => numbers.reduce((total, each) => total + each, 0);

/** Calls `onEscape` while `active`, unless a dialog, a menu or a field had a use for the key. */
function useEscape(active: boolean, onEscape: () => void) {
  const latest = useRef(onEscape);
  useEffect(() => {
    latest.current = onEscape;
  });
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      latest.current();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [active]);
}

/** The bar's start: how much changed, and the way to it. */
function BarToggle({
  ref,
  open,
  onClick,
  children,
}: {
  ref: RefObject<HTMLButtonElement | null>;
  open: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      ref={ref}
      type="button"
      aria-expanded={open}
      className="flex min-h-control-sm min-w-fit flex-1 items-center gap-2 rounded-lg px-2 text-left max-sm:gap-1.5 max-sm:px-1.5 whitespace-nowrap text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11"
      onClick={onClick}
    >
      {children}
    </button>
  );
}

const checkIcons: Record<Run["state"], ReactNode> = {
  running: <LoaderCircle className="animate-spin" />,
  passed: <CircleCheck className="text-ok" />,
  failed: <CircleX className="text-destructive" />,
  stopped: <CircleX className="text-muted-foreground" />,
};

/** How the Check goes. A phone has room for the last word, or for the icon alone. */
function CheckWords({ state }: { state: Run["state"] }) {
  if (state === "running") {
    return <span className="max-sm:sr-only">{t("workspaces.check.checking")}</span>;
  }
  return (
    <>
      <span className="max-sm:sr-only">{t("workspaces.check.name")}</span>{" "}
      <span className="inline-block max-sm:first-letter:uppercase">
        {t(`workspaces.check.${state}`)}
      </span>
    </>
  );
}

function useRunCheck(workspaceId: string) {
  const run = useMutation({
    ...orpc.workspace.runCheck.mutationOptions(),
    onError: (error) => sayWithReason(t("workspaces.check.runFailed"), error),
  });
  return { pending: run.isPending, run: () => run.mutate({ workspaceId }) };
}

/** Runs the Check, stops it, and says how it went; its words open what it printed. */
function CheckControl({
  workspace,
  toggle,
  open,
  onToggle,
  describedBy,
}: {
  workspace: Workspace;
  toggle: RefObject<HTMLButtonElement | null>;
  open: boolean;
  onToggle: () => void;
  /** The id of the words that say why the bar's actions wait. */
  describedBy: string | undefined;
}) {
  const { check } = workspace;
  const can = workspaceActions(workspace);
  const { pending, run } = useRunCheck(workspace.id);
  const stop = useMutation({
    ...orpc.workspace.stopCheck.mutationOptions(),
    onError: (error) => sayWithReason(t("workspaces.check.stopFailed"), error),
  });
  if (!check) {
    return (
      <Button
        size="sm"
        variant="ghost"
        disabled={pending || !can.runCheck.allowed}
        aria-describedby={can.runCheck.allowed ? undefined : describedBy}
        onClick={run}
      >
        <Play />
        <span className="max-sm:sr-only">{t("workspaces.check.run")}</span>
        <span aria-hidden className="sm:hidden">
          {t("workspaces.check.runShort")}
        </span>
      </Button>
    );
  }
  return (
    <>
      <Button ref={toggle} size="sm" variant="ghost" aria-expanded={open} onClick={onToggle}>
        {checkIcons[check.state]}
        <span role="status" data-testid="check-state">
          <CheckWords state={check.state} />
        </span>
      </Button>
      {can.stopCheck.allowed && (
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t("workspaces.check.stop")}
          title={t("workspaces.check.stop")}
          disabled={stop.isPending}
          onClick={() => stop.mutate({ workspaceId: workspace.id })}
        >
          <Square className="fill-current" />
        </Button>
      )}
    </>
  );
}

/** What the Check ran and printed, as it prints it, and what can be done about it. */
function CheckResult({
  workspace,
  check,
  liveOutput,
  onSent,
}: {
  workspace: Workspace;
  check: Run;
  liveOutput: string;
  onSent: () => void;
}) {
  const can = workspaceActions(workspace);
  const { pending, run } = useRunCheck(workspace.id);
  // It goes to the Workspace's current chat, which waits while another works.
  const otherWorking = useWorkingChat(workspace.id, workspace.sessionId ?? undefined);
  const send = useMutation({
    ...orpc.workspace.sendCheck.mutationOptions(),
    onSuccess: onSent,
    onError: (error) => sayWithReason(t("workspaces.check.sendFailed"), error),
  });
  const whyId = useId();
  const running = check.state === "running";
  const failed = check.state === "failed" || check.state === "stopped";
  const whyNot = otherWorking
    ? "another-session-working"
    : can.sendCheck.allowed
      ? null
      : can.sendCheck.reason;
  const output = running ? liveOutput : check.output;
  return (
    <div className="flex flex-col gap-2">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-mono text-code text-strong">{check.command}</span>
        <span className="text-muted-foreground">{outcomeOf(check)}</span>
      </p>
      {output ? (
        <OutputLog label={t("workspaces.check.output")} output={output} short />
      ) : (
        <p className="text-muted-foreground">
          {t(running ? "workspaces.check.nothingYet" : "workspaces.check.nothing")}
        </p>
      )}
      {!running && (
        <div className="flex flex-wrap items-center gap-2">
          {failed && (
            <Button
              size="sm"
              disabled={send.isPending || whyNot !== null}
              aria-describedby={whyNot ? whyId : undefined}
              onClick={() => send.mutate({ workspaceId: workspace.id })}
            >
              <SendHorizontal />
              {t("workspaces.check.send")}
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={pending || !can.runCheck.allowed}
            onClick={run}
          >
            <Play />
            {t("workspaces.check.runAgain")}
          </Button>
          {failed && whyNot && (
            <p id={whyId} className="text-2xs text-muted-foreground">
              {withheldWords("sending", whyNot)}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function outcomeOf({ state, exitCode }: Run): string {
  return state === "failed" && exitCode !== null
    ? t("workspaces.check.outcome.failedWith", { code: String(exitCode) })
    : t(`workspaces.check.outcome.${state}`);
}
