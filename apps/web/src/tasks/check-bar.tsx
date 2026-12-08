// The Project's check on a task's page (plan step 5.5): run it, watch its
// output, and send a failure to the agent. The output shown is what Loom
// keeps: the last 100 lines and earlier error lines, at most 16 KiB.

import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import type { Task } from "@loom/contract";
import { useMutation } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleX,
  LoaderCircle,
  Play,
  SendHorizontal,
  Square,
} from "lucide-react";
import { useState } from "react";
import { useProjects } from "../projects/projects-query.ts";
import { orpc } from "../rpc/client.ts";
import { OutputLog } from "./output-log.tsx";

export function CheckBar({ task, output }: { task: Task; output: string }) {
  const project = useProjects()?.find((candidate) => candidate.id === task.projectId);
  const check = task.check;
  const running = check?.state === "running";
  const failed = check?.state === "failed" || check?.state === "stopped";
  const [shown, setShown] = useState<boolean | null>(null);
  const open = shown ?? (running || failed);

  const run = useMutation({
    ...orpc.task.runCheck.mutationOptions(),
    onSuccess: () => setShown(null),
    onError: (error) => toast.error(error.message || "Couldn't run the check"),
  });
  const stop = useMutation({
    ...orpc.task.stopCheck.mutationOptions(),
    onError: () => toast.error("Couldn't stop the check"),
  });
  const send = useMutation({
    ...orpc.task.sendCheck.mutationOptions(),
    onSuccess: () => {
      setShown(false);
      toast.success("Check output sent to the agent");
    },
    onError: () => toast.error("Couldn't send the check output"),
  });
  if (!project?.checkCommand) return null;

  // Live output while it runs; once it ends, the trimmed tail Loom kept.
  const text = running ? output : (check?.output ?? "");
  return (
    <section aria-label="Check" className="flex shrink-0 flex-col gap-2 border-b px-4 py-2">
      <div className="flex min-h-7 flex-wrap items-center gap-2">
        {check && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={open ? "Hide the check output" : "Show the check output"}
            aria-expanded={open}
            onClick={() => setShown(!open)}
          >
            {open ? <ChevronDown /> : <ChevronRight />}
          </Button>
        )}
        <CheckSummary task={task} command={project.checkCommand} />
        {running ? (
          <Button
            size="sm"
            variant="outline"
            disabled={stop.isPending}
            onClick={() => stop.mutate({ taskId: task.id })}
          >
            <Square />
            Stop
          </Button>
        ) : (
          <>
            {failed && task.sessionId && task.state === "open" && (
              <Button
                size="sm"
                disabled={send.isPending}
                onClick={() => send.mutate({ taskId: task.id })}
              >
                <SendHorizontal />
                Send to agent
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={run.isPending}
              onClick={() => run.mutate({ taskId: task.id })}
            >
              <Play />
              {check ? "Run again" : "Run check"}
            </Button>
          </>
        )}
      </div>
      {open && text && <OutputLog label="Check output" output={text} short />}
    </section>
  );
}

function CheckSummary({ task, command }: { task: Task; command: string }) {
  const check = task.check;
  const words = (() => {
    switch (check?.state) {
      case undefined:
        return { icon: null, text: "Not checked yet" };
      case "running":
        return {
          icon: <LoaderCircle className="size-4 shrink-0 animate-spin" />,
          text: "Checking…",
        };
      case "passed":
        return {
          icon: <CircleCheck className="size-4 shrink-0 text-muted-foreground" />,
          text: "Check passed",
        };
      case "failed":
        return {
          icon: <CircleX className="size-4 shrink-0 text-destructive" />,
          text: `Check failed${check.exitCode === null ? "" : ` with exit code ${check.exitCode}`}`,
        };
      case "stopped":
        return {
          icon: <CircleX className="size-4 shrink-0 text-destructive" />,
          text: "Check stopped",
        };
    }
  })();
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2 text-sm">
      {words.icon}
      <span data-testid="check-state" className="shrink-0 whitespace-nowrap">
        {words.text}
      </span>
      <span className="min-w-0 truncate font-mono text-2xs text-muted-foreground">{command}</span>
    </span>
  );
}
