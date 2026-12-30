// What Loom can't work without, when it is missing, on the page Loom opens on:
// each with its fix. A Loom that has it all says nothing. Every check is in
// Settings → Doctor.

import type { DoctorCheckId, DoctorReport } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { doctorLink } from "../shell/links.ts";
import { CheckWords, useDoctorReport } from "./doctor-section.tsx";

/** The rest is needed for some work only (the GitHub CLI), or makes it faster or easier. */
const needed: ReadonlySet<DoctorCheckId> = new Set([
  "claude",
  "claude-sign-in",
  "git",
  "worktree-root",
]);

function missingIn({ checks }: DoctorReport) {
  const failed = checks.filter(({ id, status }) => status === "fail" && needed.has(id));
  // Without Claude Code there is nothing to sign in to yet.
  const noClaude = failed.some(({ id }) => id === "claude");
  return noClaude ? failed.filter(({ id }) => id !== "claude-sign-in") : failed;
}

/** Shown at `/`, and wherever else Loom opened until the person goes on from there. */
export function SomethingMissing() {
  const router = useRouter();
  const atStart = useRouterState({ select: ({ location }) => location.pathname === "/" });
  const [wentOn, setWentOn] = useState(false);
  useEffect(
    // Where an address leads on by itself, it replaces the one before.
    () => router.history.subscribe(({ action }) => action.type !== "REPLACE" && setWentOn(true)),
    [router],
  );
  return atStart || !wentOn ? <Missing /> : null;
}

function Missing() {
  const report = useDoctorReport();
  const missing = report.data ? missingIn(report.data) : [];
  if (missing.length === 0) return null;
  return (
    <div className="mx-auto max-h-1/2 w-full max-w-3xl shrink-0 overflow-y-auto px-4 pt-2 sm:px-6">
      <section
        aria-labelledby="something-missing"
        className="flex flex-col gap-3 rounded-xl bg-card p-4 text-row text-card-foreground"
      >
        <p id="something-missing" className="flex items-center gap-2 font-medium text-strong">
          <TriangleAlert aria-hidden className="size-4 shrink-0 text-destructive" />
          {t("doctor.somethingMissing")}
        </p>
        <ul className="flex flex-col gap-3">
          {missing.map((check) => (
            <li key={check.id} className="flex flex-col gap-1">
              <CheckWords check={check} />
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={report.isFetching}
            onClick={() => void report.refetch()}
          >
            <RefreshCw className={cn(report.isFetching && "animate-spin")} />
            {t("doctor.again")}
          </Button>
          <Button size="sm" variant="ghost" asChild>
            <Link {...doctorLink}>{t("doctor.seeAll")}</Link>
          </Button>
        </div>
      </section>
    </div>
  );
}
