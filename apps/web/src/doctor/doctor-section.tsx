// Settings → Doctor: what Loom needs on this machine, checked. Each check passes
// or fails, says what Loom found, and gives a fix in plain words.

import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import type { DoctorCheck, DoctorReport } from "@loom/contract";
import { cn } from "@loom/ui/lib/class-names";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import {
  CircleCheck,
  CircleMinus,
  CircleX,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { useEffect } from "react";
import { CodeSpans } from "../code/code-spans.tsx";
import { orpc } from "../rpc/client.ts";
import { Section } from "../settings/section.tsx";
import { doctorLink } from "../shell/links.ts";

export function useDoctorReport() {
  return useQuery({ ...orpc.doctor.run.queryOptions(), staleTime: Infinity, retry: false });
}

export function DoctorSection() {
  const { hash } = doctorLink;
  const asked = useLocation({ select: (location) => location.hash === hash });
  // The router scrolls to it only when it is there already, and it waits for the settings.
  useEffect(() => {
    if (asked) document.getElementById(hash)?.scrollIntoView();
  }, [asked, hash]);
  return (
    // At least the screen's height until the checks are in, so that they don't
    // push it away from where the scroll put it.
    <div className="has-aria-busy:min-h-svh">
      <Section
        id={hash}
        title="Doctor"
        note="What Loom needs on this machine, checked. Each problem comes with a fix."
      >
        <DoctorChecks />
      </Section>
    </div>
  );
}

function DoctorChecks() {
  const report = useDoctorReport();
  const checks = report.data?.checks;
  const queryClient = useQueryClient();
  const fix = useMutation({
    ...orpc.doctor.fix.mutationOptions(),
    onSuccess: (check) => {
      queryClient.setQueryData<DoctorReport>(
        orpc.doctor.run.queryKey(),
        (current) =>
          current && {
            ...current,
            checks: current.checks.map((candidate) =>
              candidate.id === check.id ? check : candidate,
            ),
          },
      );
      if (check.status === "pass") toast.success(`${check.title}: fixed`);
    },
    onError: () => toast.error("Couldn't make the fix"),
  });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 text-row text-muted-foreground">
          {report.isFetching
            ? "Checking Claude Code, the GitHub CLI, Git, long paths, the Worktree root, Defender and remote access…"
            : checks
              ? summary(checks)
              : ""}
        </p>
        <Button
          size="sm"
          variant="outline"
          disabled={report.isFetching}
          onClick={() => void report.refetch()}
        >
          <RefreshCw className={cn(report.isFetching && "animate-spin")} />
          Check again
        </Button>
      </div>
      {report.isError && (
        <p role="alert" className="text-row text-destructive">
          Loom couldn't run the checks: {report.error.message}
        </p>
      )}
      <ul
        aria-label="Checks"
        aria-busy={report.isPending}
        className="flex flex-col divide-y rounded-xl shadow-card"
      >
        {checks
          ? checks.map((check) => (
              <CheckRow
                key={check.id}
                check={check}
                fixing={fix.isPending}
                onFix={() => check.action && fix.mutate({ action: check.action })}
              />
            ))
          : report.isPending && (
              <li className="flex items-center gap-2 px-4 py-3 text-row text-muted-foreground">
                <LoaderCircle className="size-4 animate-spin" />
                Checking…
              </li>
            )}
      </ul>
    </div>
  );
}

function summary(checks: readonly DoctorCheck[]): string {
  const failed = checks.filter((check) => check.status === "fail").length;
  return failed === 0
    ? "Everything Loom needs is in place."
    : `${failed} of ${checks.length} need attention.`;
}

function CheckRow({
  check,
  fixing,
  onFix,
}: {
  check: DoctorCheck;
  fixing: boolean;
  onFix: () => void;
}) {
  return (
    <li
      data-check={check.id}
      data-status={check.status}
      className="flex items-start gap-3 px-4 py-3"
    >
      <StatusIcon status={check.status} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <CheckWords check={check} />
      </div>
      {check.action === "add-defender-exclusion" && (
        <Button size="sm" disabled={fixing} onClick={onFix}>
          <ShieldCheck />
          {fixing ? "Waiting for approval…" : "Add the exclusion"}
        </Button>
      )}
    </li>
  );
}

/** A check's name, what Loom found, and the fix when it failed. */
export function CheckWords({ check }: { check: DoctorCheck }) {
  return (
    <>
      <span className="text-row font-medium">{check.title}</span>
      <span className="text-row break-words text-muted-foreground">
        <CodeSpans text={check.detail} />
      </span>
      {check.fix && (
        <span className="text-row break-words">
          <CodeSpans text={check.fix} />
        </span>
      )}
    </>
  );
}

function StatusIcon({ status }: { status: DoctorCheck["status"] }) {
  const label = status === "pass" ? "Passed" : status === "fail" ? "Failed" : "Doesn't apply";
  const classes = "mt-0.5 size-4 shrink-0";
  switch (status) {
    case "pass":
      return <CircleCheck aria-label={label} className={cn(classes, "text-muted-foreground")} />;
    case "fail":
      return <CircleX aria-label={label} className={cn(classes, "text-destructive")} />;
    case "skip":
      return <CircleMinus aria-label={label} className={cn(classes, "text-muted-foreground")} />;
  }
}
