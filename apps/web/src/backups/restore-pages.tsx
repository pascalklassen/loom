// What fills the window instead of Loom around a restore: while it runs, once
// it is done, and when Loom has no database to open with. Nothing else is
// there then, so these pages have no sidebar and no way elsewhere.

import type { DatabaseTrouble, RestoredBackup } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { GitBranch, LoaderCircle, TriangleAlert } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { Around } from "../around.tsx";
import { whyFailed } from "../failure.ts";
import { host } from "../host.ts";
import { orpc } from "../rpc/client.ts";
import { Page, PageSection } from "../shell/page.tsx";
import { useTitleBarLook } from "../shell/title-bar.ts";
import { useAfter } from "../use-after.ts";
import { useNow } from "../workspaces/workspace-age.ts";
import { backupDay, backupTitle, sizeWords } from "./backup-words.ts";
import { backupsQuery } from "./backups-query.ts";
import { RestoreFromFolder } from "./restore-from-folder.tsx";
import { RestoreProgress, useRestore } from "./restore-question.tsx";

function WholeWindow({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex h-svh flex-col overflow-hidden bg-background text-foreground">
      {host.titleBar && <WindowBar />}
      <main className="min-h-0 flex-1 overflow-auto">
        <Page title={title}>{children}</Page>
      </main>
    </div>
  );
}

/** Where the page draws the window's title bar: it moves the window, and its buttons sit on it. */
function WindowBar() {
  const bar = useRef<HTMLElement>(null);
  useTitleBarLook(bar);
  return (
    <header
      ref={bar}
      data-title-bar
      className="min-h-11.5 shrink-0 bg-background text-foreground"
    />
  );
}

/** From then on something may have gone wrong. */
const longMs = 30_000;

export function RestoringPage() {
  const long = useAfter(true, longMs);
  return (
    <WholeWindow title={t("backups.goingBack")}>
      <div role="status" className="flex flex-col gap-3 text-row">
        <p className="flex items-center gap-2 text-strong">
          <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin" />
          {t("backups.stopsAndStarts")}
        </p>
        <p className="text-muted-foreground">
          {long ? t("backups.takesLong") : t("backups.goesOn")}
        </p>
      </div>
    </WholeWindow>
  );
}

export function RestoredPage({ restored }: { restored: RestoredBackup }) {
  const now = useNow();
  const queryClient = useQueryClient();
  const dismiss = useMutation({
    ...orpc.backup.dismissRestored.mutationOptions(),
    onSuccess: (status) => queryClient.setQueryData(backupsQuery.queryKey, status),
  });
  const { madeAt, closed, worktrees, damagedFile } = restored;
  return (
    <WholeWindow title={t("backups.isBack", { when: backupDay(madeAt, now) })}>
      <div className="flex flex-col gap-2 text-row wrap-anywhere">
        <p>{t("backups.foldersAsLeft")}</p>
        {closed > 0 && <p>{t("backups.closedNow", { count: closed })}</p>}
        {damagedFile && (
          <p>
            <Around text={(file) => t("backups.damagedKeptAs", { file })}>
              <span className="font-mono text-code">{damagedFile}</span>
            </Around>
          </p>
        )}
      </div>
      {worktrees.length > 0 && (
        <PageSection title={t("backups.unknownWorktrees")}>
          <p className="text-row text-muted-foreground">{t("backups.unknownWorktreesAbout")}</p>
          <ul aria-label={t("backups.unknownWorktrees")} className="flex flex-col">
            {worktrees.map(({ path, branch }) => (
              <li
                key={path}
                className="flex flex-col gap-0.5 border-b py-2 text-row wrap-anywhere last:border-b-0"
              >
                <span className="flex items-start gap-2 text-strong">
                  <GitBranch aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  {branch ? (
                    <span className="min-w-0 font-mono text-code">{branch}</span>
                  ) : (
                    t("backups.noBranch")
                  )}
                </span>
                <span className="pl-6 font-mono text-code text-muted-foreground">{path}</span>
              </li>
            ))}
          </ul>
        </PageSection>
      )}
      {dismiss.isError && (
        <p role="alert" className="text-row text-destructive">
          {whyFailed(dismiss.error)}
        </p>
      )}
      <Button
        className="self-start"
        disabled={dismiss.isPending}
        onClick={() => dismiss.mutate({})}
      >
        {t("backups.openLoom")}
      </Button>
    </WholeWindow>
  );
}

export function TroublePage({
  trouble,
  restoreFailure,
}: {
  trouble: DatabaseTrouble;
  /** Why the last try to go back to a backup failed. */
  restoreFailure: string | null;
}) {
  const now = useNow();
  const queryClient = useQueryClient();
  const restore = useRestore();
  const startEmpty = useMutation({
    ...orpc.backup.startEmpty.mutationOptions(),
    onSuccess: (status) => queryClient.setQueryData(backupsQuery.queryKey, status),
  });
  const { kind, file, why, offer, noOffer } = trouble;
  const pending = restore.isPending || startEmpty.isPending;
  const error = restore.error ?? startEmpty.error;
  const failure = error ? whyFailed(error) : restoreFailure;
  const path = <span className="font-mono text-code">{file}</span>;
  return (
    <WholeWindow
      title={kind === "damaged" ? t("backups.databaseDamaged") : t("backups.databaseGone")}
    >
      <div className="flex flex-col gap-2 text-row wrap-anywhere">
        {kind === "damaged" ? (
          <p>
            <Around text={(at) => t("backups.cantRead", { file: at, why: why ?? "" })}>
              {path}
            </Around>
          </p>
        ) : (
          <p>
            <Around text={(at) => t("backups.fileGone", { file: at })}>{path}</Around>
          </p>
        )}
        <p className="text-muted-foreground">
          {kind === "damaged" ? t("backups.damagedStays") : t("backups.foldersStay")}
        </p>
      </div>
      <div className="flex items-start gap-3 rounded-xl px-4 py-3 text-row shadow-card">
        {!offer && <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />}
        <div className="flex min-w-0 flex-col gap-0.5 wrap-anywhere">
          {offer ? (
            <>
              <p className="text-muted-foreground">{t("backups.newestThatOpens")}</p>
              <p className="text-strong">
                {backupTitle(offer.madeAt, now)}{" "}
                <span className="text-muted-foreground">{sizeWords(offer.size)}</span>
              </p>
              <p className="text-muted-foreground">{t("backups.notInIt")}</p>
            </>
          ) : (
            <p className="text-strong">{noOffer}</p>
          )}
        </div>
      </div>
      <RestoreProgress pending={pending} />
      {failure && (
        <p role="alert" className="text-row wrap-anywhere text-destructive">
          {failure}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {offer && (
          <Button disabled={pending} onClick={() => restore.mutate({ name: offer.name })}>
            {t("backups.restoreThis")}
          </Button>
        )}
        <RestoreFromFolder present="no-database">
          <Button variant={offer ? "ghost" : "default"} disabled={pending}>
            {offer ? t("backups.fromAnother") : t("backups.fromAFolder")}
          </Button>
        </RestoreFromFolder>
        {!offer && (
          <Button variant="ghost" disabled={pending} onClick={() => startEmpty.mutate({})}>
            {t("backups.startEmpty")}
          </Button>
        )}
      </div>
    </WholeWindow>
  );
}
