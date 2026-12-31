// Settings → Backups: when the last one was made, the folder their second
// copies go into, "Back up now", and the backups to go back to.

import type { BackupFile, BackupStatus, KeptBackup, SecondCopy } from "@loom/contract";
import { dateFormat, t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Fold } from "@loom/ui/components/fold";
import { Input } from "@loom/ui/components/input";
import { cn } from "@loom/ui/lib/class-names";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FolderOpen, LoaderCircle, TriangleAlert } from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";
import { Around } from "../around.tsx";
import { whyFailed, withReason } from "../failure.ts";
import { host } from "../host.ts";
import { orpc } from "../rpc/client.ts";
import { Section } from "../settings/section.tsx";
import { backupsLink } from "../shell/links.ts";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import { longAge, useNow } from "../workspaces/workspace-age.ts";
import { BackupList } from "./backup-list.tsx";
import { backupsQuery, useBackups, useKeptBackups } from "./backups-query.ts";
import { RestoreDialog } from "./restore-question.tsx";

export function BackupsSection() {
  const status = useBackups();
  const make = useMutation(orpc.backup.make.mutationOptions());
  const making = make.isPending || status?.doing === "making";
  return (
    <Section
      id={backupsLink.hash}
      title={t("backups.title")}
      note={t("backups.note")}
      action={
        <Button
          size="sm"
          variant="outline"
          disabled={!status || status.doing !== null || make.isPending}
          onClick={() => make.mutate({})}
        >
          {t("backups.make")}
        </Button>
      }
    >
      <div aria-busy={!status} className="flex flex-col gap-3">
        {status && <LastBackup status={status} making={making} />}
        {make.isError && (
          <p role="alert" className="text-row text-destructive">
            {withReason(t("backups.makeFailed"), make.error)}
          </p>
        )}
        {status && <SecondCopyCard copy={status.secondCopy} copying={status.doing === "copying"} />}
        {status?.restoreFailure && (
          <p role="alert" className="text-row wrap-anywhere text-destructive">
            {t("backups.restoreFailed", { why: status.restoreFailure })}
          </p>
        )}
        {status && <KeptBackups folder={status.secondCopy?.folder ?? null} />}
      </div>
    </Section>
  );
}

/** What to go back to: all of Loom's backups, wherever they lie. */
function KeptBackups({ folder }: { folder: string | null }) {
  const kept = useKeptBackups();
  const [chosen, setChosen] = useState<BackupFile | null>(null);
  const whereOf = (places: KeptBackup["places"]) => {
    if (!folder) return null;
    if (places.length > 1) return t("backups.inBoth");
    return places[0] === "beside" ? t("backups.onlyBeside") : t("backups.onlySecond");
  };
  return (
    <div aria-busy={kept.isPending} className="flex flex-col gap-1">
      <h3 className="text-row font-medium text-strong">{t("backups.goBack")}</h3>
      {kept.isError && (
        <p role="alert" className="text-row text-destructive">
          {withReason(t("backups.listFailed"), kept.error)}
        </p>
      )}
      {kept.data &&
        (kept.data.backups.length > 0 ? (
          <BackupList backups={kept.data.backups} whereOf={whereOf} onRestore={setChosen} />
        ) : (
          <p className="text-row text-muted-foreground">{t("backups.noneYet")}</p>
        ))}
      {kept.data?.problem && (
        <p className="text-row text-muted-foreground">
          {t("backups.folderNotListed", { why: kept.data.problem })}
        </p>
      )}
      <RestoreDialog backup={chosen} onClose={() => setChosen(null)} />
    </div>
  );
}

function LastBackup({ status, making }: { status: BackupStatus; making: boolean }) {
  const now = useNow();
  const { madeAt, failure } = status;
  const last = madeAt === null ? null : <Age at={madeAt} now={now} />;
  if (useAfter(making, spinnerAfterMs)) return <Doing>{t("backups.making")}</Doing>;
  if (failure) {
    return (
      <div className="flex flex-col gap-0.5 text-row">
        <p className="flex items-start gap-2 text-destructive">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 wrap-anywhere">{t("backups.lastFailed", { why: failure })}</span>
        </p>
        <p className="pl-6 text-muted-foreground">
          {last ? (
            <Around text={(ago) => t("backups.newestFrom", { ago })}>{last}</Around>
          ) : (
            t("backups.noneYet")
          )}
        </p>
      </div>
    );
  }
  return (
    <p className="text-row">
      {last ? (
        <Around text={(ago) => t("backups.last", { ago })}>{last}</Around>
      ) : (
        t("backups.noBackupYet")
      )}
    </p>
  );
}

/** The folder with the second copies, or why there should be one. */
function SecondCopyCard({ copy, copying }: { copy: SecondCopy | null; copying: boolean }) {
  const now = useNow();
  const showCopying = useAfter(copying, spinnerAfterMs);
  const late = copy?.lateDays != null;
  return (
    <div
      data-late={late || undefined}
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl px-4 py-3 text-row",
        late ? "bg-needs-you text-strong" : "shadow-card",
      )}
    >
      {(!copy || copy.problem) && <TriangleAlert aria-hidden className="size-4 shrink-0" />}
      <div className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
        <p className="text-strong">
          {copy ? (
            <Around text={(folder) => t("backups.secondIn", { folder })}>
              <span className="font-mono text-code wrap-anywhere">{copy.folder}</span>
            </Around>
          ) : (
            t("backups.noSecond")
          )}
        </p>
        <div className={cn("wrap-anywhere", !late && "text-muted-foreground")}>
          {showCopying ? (
            <Doing>{t("backups.copying")}</Doing>
          ) : (
            <p>{copy ? <HowItIs copy={copy} now={now} /> : t("backups.deadDisk")}</p>
          )}
        </div>
      </div>
      <FolderChoice folder={copy?.folder ?? null} />
    </div>
  );
}

function HowItIs({ copy, now }: { copy: SecondCopy; now: number }) {
  const { lateDays, problem: why } = copy;
  if (lateDays) return t("backups.lateFor", { count: lateDays, why: why ?? "" });
  if (why) return t("backups.newestNotThere", { why });
  if (copy.copiedAt === null) return t("backups.nothingThere");
  return (
    <Around text={(ago) => t("backups.lastCopied", { ago })}>
      <Age at={copy.copiedAt} now={now} />
    </Around>
  );
}

/** Picks the folder: in the system's picker where there is one, else as a path. */
function FolderChoice({ folder }: { folder: string | null }) {
  const [typing, setTyping] = useState(false);
  const [path, setPath] = useState("");
  const open = useRef<HTMLButtonElement>(null);
  const fieldId = useId();
  const errorId = useId();
  const queryClient = useQueryClient();
  const pick = useMutation({
    ...orpc.backup.pickFolder.mutationOptions(),
    onSuccess: (status) => {
      queryClient.setQueryData(backupsQuery.queryKey, status);
      close();
    },
  });
  const close = () => {
    setTyping(false);
    pick.reset();
    open.current?.focus();
  };
  const choose = async () => {
    if (!host.has("folderPicker")) {
      setPath(folder ?? "");
      return setTyping(true);
    }
    const picked = await host.pickFolder().catch(() => null);
    if (picked) pick.mutate({ folder: picked });
  };
  const error = pick.isError && (
    <p id={errorId} role="alert" className="basis-full text-destructive">
      {whyFailed(pick.error)}
    </p>
  );
  return (
    <>
      <Button
        ref={open}
        size="sm"
        variant="outline"
        aria-expanded={typing || undefined}
        disabled={pick.isPending}
        onClick={() => (typing ? close() : void choose())}
      >
        <FolderOpen />
        {folder ? t("backups.changeFolder") : t("backups.chooseFolder")}
      </Button>
      <Fold open={typing} className="basis-full">
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (path.trim()) pick.mutate({ folder: path });
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") close();
          }}
        >
          <label htmlFor={fieldId}>{t("backups.folderLabel")}</label>
          <div className="flex gap-2">
            <Input
              id={fieldId}
              variant="path"
              autoFocus
              value={path}
              onChange={(event) => {
                setPath(event.target.value);
                if (pick.isError) pick.reset();
              }}
              placeholder={t("backups.folderExample")}
              spellCheck={false}
              autoComplete="off"
              aria-invalid={pick.isError || undefined}
              aria-describedby={pick.isError ? errorId : undefined}
            />
            <Button type="submit" variant="outline" disabled={pick.isPending || !path.trim()}>
              {t("backups.useFolder")}
            </Button>
          </div>
          {error}
        </form>
      </Fold>
      {!typing && error}
    </>
  );
}

function Doing({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="flex items-center gap-2 text-row text-muted-foreground">
      <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin" />
      {children}
    </p>
  );
}

const exactly = dateFormat({ dateStyle: "medium", timeStyle: "short" });

function Age({ at, now }: { at: number; now: number }) {
  return (
    <time dateTime={new Date(at).toISOString()} title={exactly(at)}>
      {longAge(at, now)}
    </time>
  );
}
