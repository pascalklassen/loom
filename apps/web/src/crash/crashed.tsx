// What shows in place of a screen that crashed: a way on, and what became of the report
// that Loom sends by itself. A page crashes alone, with the sidebar and the top bar still
// there; what crashed around the pages takes the window.

import type { CrashOutcome } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { ORPCError } from "@orpc/client";
import { useMutation } from "@tanstack/react-query";
import { useCanGoBack, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { whyFailed } from "../failure.ts";
import { orpc } from "../rpc/client.ts";
import { copyText } from "../shell/copy-text.ts";
import { Page } from "../shell/page.tsx";
import { WholeWindow } from "../shell/whole-window.tsx";
import { crashReportOf, detailsOf, didNotArrive } from "./crash-report.ts";

const reload = () => location.reload();

/** The page of a route that crashed, or that couldn't be loaded. */
export function CrashedPage({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const missing = didNotArrive(error);
  // The server said no, and why, before there was anything to draw.
  const refused = error instanceof ORPCError;
  const again = async () => {
    await router.invalidate();
    reset();
  };
  return (
    <Page
      title={missing || refused ? t("crash.notOpened") : t("crash.page")}
      note={missing ? t("crash.outOfReach") : refused ? whyFailed(error) : t("crash.pageNote")}
    >
      <Ways>
        {missing ? (
          <Button onClick={reload}>{t("crash.reload")}</Button>
        ) : (
          <Button onClick={() => void again()}>{t("crash.tryAgain")}</Button>
        )}
        {canGoBack && (
          <Button variant="outline" onClick={() => router.history.back()}>
            {t("crash.back")}
          </Button>
        )}
      </Ways>
      {!missing && !refused && <Report error={error} />}
    </Page>
  );
}

/** The whole window, when the shell crashed or what is around it. */
export function CrashedLoom({ error }: Pick<ErrorComponentProps, "error">) {
  const missing = didNotArrive(error);
  return (
    <WholeWindow
      title={t("crash.loom")}
      note={missing ? t("crash.outOfReach") : t("crash.loomNote")}
    >
      <Ways>
        <Button onClick={reload}>{t("crash.reload")}</Button>
        {/* Loaded anew as well: what crashed may be what Reload opens again. */}
        <Button variant="outline" onClick={() => location.assign("/")}>
          {t("crash.home")}
        </Button>
      </Ways>
      {!missing && <Report error={error} />}
    </WholeWindow>
  );
}

const Ways = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-2">{children}</div>
);

/** Sends the report once, and says where it is. */
function Report({ error }: { error: unknown }) {
  const router = useRouter({ warn: false }) as ReturnType<typeof useRouter> | undefined;
  const { mutate, data, isError, variables } = useMutation(orpc.crash.report.mutationOptions());
  useEffect(() => {
    // Not at once: in development React takes every effect back and runs it again.
    const soon = setTimeout(() => mutate(crashReportOf(error, router)));
    return () => clearTimeout(soon);
  }, [mutate, error, router]);

  if (data && "number" in data) {
    return (
      <p role="status" className="text-row">
        <a
          href={data.url}
          target="_blank"
          rel="noreferrer"
          className="text-link underline-offset-4 hover:underline touch:inline-flex touch:min-h-11 touch:items-center"
        >
          {t(`crash.${data.state}`, { number: data.number })}
        </a>
      </p>
    );
  }
  const said = data ? whyNotReported(data) : isError ? t("crash.notSent") : null;
  return (
    <div className="flex flex-col items-start gap-2 text-row text-muted-foreground">
      <p role="status">{said ?? t("crash.sending")}</p>
      {said && (
        <Ways>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              mutate({ ...variables!, insisted: variables!.insisted || data?.state === "held" })
            }
          >
            {data?.state === "held" ? t("crash.report") : t("crash.sendAgain")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => copyText(detailsOf(error), t("crash.details"))}
          >
            {t("crash.copyDetails")}
          </Button>
        </Ways>
      )}
    </div>
  );
}

function whyNotReported(outcome: Extract<CrashOutcome, { why: string }>): string {
  switch (outcome.why) {
    case "changed":
      return t("crash.changed");
    case "unknown":
      return t("crash.unknown");
    case "no-gh":
      return t("crash.noGh");
    case "signed-out":
      return t("crash.signedOut");
    case "unreachable":
      return t("crash.unreachable");
  }
}
