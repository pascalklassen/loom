// What fills the window instead of Loom around a restore: while it runs, once
// it is done, and when Loom has no database to open with. Nothing else is
// there then, so these pages have no sidebar and no way elsewhere.

import type { DatabaseTrouble, RestoredBackup } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { GitBranch, LoaderCircle, TriangleAlert } from "lucide-react";
import { useRef, type ReactNode } from "react";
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
    <WholeWindow title="Going back to the backup">
      <div role="status" className="flex flex-col gap-3 text-row">
        <p className="flex items-center gap-2 text-strong">
          <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin" />
          Loom stops Claude, puts the backup in place and starts again.
        </p>
        <p className="text-muted-foreground">
          {long
            ? "This takes longer than it should. If Loom doesn't come back, quit it and start it again."
            : "This page goes on by itself."}
        </p>
      </div>
    </WholeWindow>
  );
}

const count = (many: number, one: string, more: string) =>
  many === 1 ? `1 ${one}` : `${many} ${more}`;

export function RestoredPage({ restored }: { restored: RestoredBackup }) {
  const now = useNow();
  const queryClient = useQueryClient();
  const dismiss = useMutation({
    ...orpc.backup.dismissRestored.mutationOptions(),
    onSuccess: (status) => queryClient.setQueryData(backupsQuery.queryKey, status),
  });
  const { madeAt, closed, worktrees, damagedFile } = restored;
  return (
    <WholeWindow title={`Loom is as it was ${backupDay(madeAt, now)}`}>
      <div className="flex flex-col gap-2 text-row wrap-anywhere">
        <p>Folders and branches are as you left them.</p>
        {closed > 0 && (
          <p>
            {count(closed, "Workspace shows", "Workspaces show")} as closed now, because{" "}
            {closed === 1 ? "its Worktree is" : "their Worktrees are"} gone.
          </p>
        )}
        {damagedFile && (
          <p>
            The damaged database is kept as{" "}
            <span className="font-mono text-code">{damagedFile}</span>.
          </p>
        )}
      </div>
      {worktrees.length > 0 && (
        <PageSection title="Worktrees the backup doesn't know">
          <p className="text-row text-muted-foreground">
            They are still there with everything in them, but no Workspace works in them any more.
            Loom lists them only this once.
          </p>
          <ul aria-label="Worktrees the backup doesn't know" className="flex flex-col">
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
                    "No branch"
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
        Open Loom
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
      title={kind === "damaged" ? "Loom's database is damaged" : "Loom's database is gone"}
    >
      <div className="flex flex-col gap-2 text-row wrap-anywhere">
        {kind === "damaged" ? (
          <p>
            Loom can't read {path}. {why}
          </p>
        ) : (
          <p>There is no {path} any more, although Loom has made backups.</p>
        )}
        <p className="text-muted-foreground">
          {kind === "damaged"
            ? "The damaged file is kept, whatever you choose. Folders and branches stay as they are."
            : "Folders and branches stay as they are, whatever you choose."}
        </p>
      </div>
      <div className="flex items-start gap-3 rounded-xl px-4 py-3 text-row shadow-card">
        {!offer && <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />}
        <div className="flex min-w-0 flex-col gap-0.5 wrap-anywhere">
          {offer ? (
            <>
              <p className="text-muted-foreground">The newest backup that opens</p>
              <p className="text-strong">
                {backupTitle(offer.madeAt, now)}{" "}
                <span className="text-muted-foreground">{sizeWords(offer.size)}</span>
              </p>
              <p className="text-muted-foreground">What came after it isn't in it.</p>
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
            Restore this backup
          </Button>
        )}
        <RestoreFromFolder present="no-database">
          <Button variant={offer ? "ghost" : "default"} disabled={pending}>
            Restore from {offer ? "another" : "a"} folder
          </Button>
        </RestoreFromFolder>
        {!offer && (
          <Button variant="ghost" disabled={pending} onClick={() => startEmpty.mutate({})}>
            Start with an empty Loom
          </Button>
        )}
      </div>
    </WholeWindow>
  );
}
