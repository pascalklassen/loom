// "Export…": what comes out and where it goes, then how far it is, then where it lies.
// Loom's server makes it, one at a time, so it goes on when this is closed.

import { exportFileUrl, type ExportAs, type ExportOf, type ExportStatus } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@loom/ui/components/dialog";
import { RadioGroup, RadioGroupItem } from "@loom/ui/components/radio-group";
import { toast } from "@loom/ui/components/sonner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FolderOpen, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { Around } from "../around.tsx";
import { whyFailed, withReason } from "../failure.ts";
import { host } from "../host.ts";
import { orpc } from "../rpc/client.ts";
import { useKnown } from "../shell/trail.ts";
import { knownNow } from "../trash/deleting.ts";
import { pagesInside } from "../trash/trash-words.ts";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import { exportQuery } from "./export-query.ts";
import { began, heardOf, useExport, type FollowedExport } from "./export-store.ts";
import {
  about,
  howFar,
  howMuch,
  leavesTemplates,
  pagesIn,
  whatIsUnread,
  whatItIs,
  fileName,
} from "./export-words.ts";

const close = () => useExport.setState({ open: false });

export function ExportDialog() {
  const { open, of, followed } = useExport();
  const known = useKnown();
  const queryClient = useQueryClient();
  const running = followed?.state === "running";
  const { data: status } = useQuery({ ...exportQuery, enabled: open || running });
  useEffect(() => {
    const ended = status !== undefined && heardOf(status);
    if (ended) sayItEnded(ended, whatItIs(ended.of, knownNow(queryClient), ended.name));
  }, [status, open, queryClient]);
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          useExport.getState().opener?.focus();
        }}
      >
        {followed ? (
          <Followed status={followed} what={whatItIs(followed.of, known, followed.name)} />
        ) : (
          of && <Question of={of} known={status !== undefined} />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** For one that ended with the dialog closed. The person knows of one they stopped. */
function sayItEnded(status: ExportStatus, what: string | null): void {
  if (status.state === "done") {
    toast.success(about("done", what), {
      description: (
        <>
          <span className="block wrap-anywhere">
            {status.folder ?? t("export.zipOnly", { zip: fileName(status) })}
          </span>
          {status.missing > 0 && (
            <span className="block">{t("export.missing", { count: status.missing })}</span>
          )}
          {status.unread.length > 0 && (
            <span className="block wrap-anywhere">{whatIsUnread(status.unread)}</span>
          )}
        </>
      ),
    });
  } else if (status.state === "failed") {
    toast.error(about("failed", what), { description: status.why, duration: Infinity });
  }
}

/** Where it would have gone, had nothing there had its name. */
interface Taken {
  /** The folder picked. */
  into: string;
  /** What is there already. */
  folder: string;
  /** A name nothing has yet. */
  free: string;
}

function useStart(of: ExportOf, as: ExportAs) {
  const queryClient = useQueryClient();
  const [taken, setTaken] = useState<Taken | null>(null);
  const start = useMutation({
    ...orpc.export.start.mutationOptions(),
    onSuccess: (started, { folder }) => {
      if (!started.began) return setTaken({ into: folder!, ...started });
      const { status } = started;
      queryClient.setQueryData(exportQuery.queryKey, (last) =>
        last?.id === status.id ? last : status,
      );
      began(status);
      if (status.into === null) saveFile(exportFileUrl(status.id), fileName(status));
    },
  });
  const choose = async () => {
    const folder = await host.pickFolder().catch(() => null);
    if (folder) start.mutate({ of, as, folder });
  };
  return { start, choose, taken };
}

/** Has the browser fetch a file and save it. */
function saveFile(url: string, name: string): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
}

/** `known` once it is clear that Loom makes no other one just now. */
function Question({ of, known }: { of: ExportOf; known: boolean }) {
  const all = useKnown();
  const as = useExport((state) => state.as);
  const { start, choose, taken } = useStart(of, as);
  const looking = useAfter(start.isPending, spinnerAfterMs);
  const waits = !known || start.isPending;
  const count = pagesIn(of, as, all);
  const problem = start.isError && (
    <p role="alert" className="wrap-anywhere text-destructive">
      {whyFailed(start.error)}
    </p>
  );
  if (taken) {
    const name = taken.folder.split(/[/\\]/).pop()!;
    return (
      <>
        <DialogHeader>
          <DialogTitle className="mr-6 wrap-anywhere">{t("export.isThere", { name })}</DialogTitle>
          <DialogDescription className="wrap-anywhere">
            <Around
              text={(folder) =>
                t(as === "loom" ? "export.fileStaysAsItIs" : "export.staysAsItIs", {
                  folder,
                  free: taken.free,
                })
              }
            >
              <Path>{taken.folder}</Path>
            </Around>
          </DialogDescription>
        </DialogHeader>
        {problem}
        <DialogFooter className="min-w-0">
          <Button variant="outline" disabled={waits} onClick={() => void choose()}>
            {t("export.anotherFolder")}
          </Button>
          <Button
            autoFocus
            className="max-w-full min-w-0 shrink"
            disabled={waits}
            onClick={() => start.mutate({ of, as, folder: taken.into, anyName: true })}
          >
            {looking && <LoaderCircle className="animate-spin" />}
            <span className="truncate">{t("export.exportAs", { free: taken.free })}</span>
          </Button>
        </DialogFooter>
      </>
    );
  }
  const toFolder = host.has("folderPicker");
  const Icon = looking ? LoaderCircle : toFolder ? FolderOpen : Download;
  return (
    <>
      <DialogHeader>
        <DialogTitle className="mr-6 wrap-anywhere">{about("ask", whatItIs(of, all))}</DialogTitle>
        <DialogDescription>
          {of.kind !== "page"
            ? t("export.pages", { count })
            : count > 1
              ? t("export.aPageWith", { inside: pagesInside(count - 1) })
              : t("export.aPage")}
        </DialogDescription>
      </DialogHeader>
      <RadioGroup<ExportAs>
        aria-label={t("export.whatFor")}
        value={as}
        onValueChange={(picked) => useExport.setState({ as: picked })}
      >
        <RadioGroupItem value="loom" description={t("export.forLoomAbout")}>
          {t("export.forLoom")}
        </RadioGroupItem>
        <RadioGroupItem value="markdown" description={t("export.forReadingAbout")}>
          {t("export.forReading")}
        </RadioGroupItem>
      </RadioGroup>
      <ul className="flex list-disc flex-col gap-1 pl-4 marker:text-muted-foreground">
        {as === "loom" ? (
          <>
            <li>{t("export.allOfIt")}</li>
            <li>{t("export.loomLeftOut")}</li>
          </>
        ) : (
          <>
            <li>{t("export.aFileEach")}</li>
            <li>{t("export.pictures")}</li>
            <li>{t("export.tables")}</li>
            {of.kind === "page" && leavesTemplates(of, all) && <li>{t("export.noTemplates")}</li>}
            {of.kind !== "page" && <li>{t("export.leftOut")}</li>}
          </>
        )}
      </ul>
      {!toFolder && as === "markdown" && (
        <p className="text-muted-foreground">{t("export.asOneZip")}</p>
      )}
      {problem}
      <DialogFooter>
        <Button variant="outline" onClick={close}>
          {t("common.cancel")}
        </Button>
        <Button
          autoFocus
          disabled={waits}
          onClick={() => (toFolder ? void choose() : start.mutate({ of, as }))}
        >
          <Icon className={looking ? "animate-spin" : undefined} />
          {t(
            toFolder ? "export.chooseFolder" : as === "loom" ? "export.saveFile" : "export.saveZip",
          )}
        </Button>
      </DialogFooter>
    </>
  );
}

function Followed({ status, what }: { status: FollowedExport; what: string | null }) {
  switch (status.state) {
    case "running":
      return <Running status={status} what={what} />;
    case "done":
      return <Done status={status} what={what} />;
    default:
      return <NotDone status={status} what={what} />;
  }
}

function Running({ status, what }: { status: ExportStatus; what: string | null }) {
  const stop = useMutation(orpc.export.stop.mutationOptions());
  const { done, all } = status.pages;
  const share = `${Math.round((done / all) * 100)}%`;
  return (
    <>
      <DialogHeader>
        <DialogTitle className="mr-6 wrap-anywhere">{about("running", what)}</DialogTitle>
        <DialogDescription className="wrap-anywhere">
          {status.into === null ? (
            t("export.savedAs", { zip: fileName(status) })
          ) : (
            <Around text={(folder) => t("export.into", { folder })}>
              <Path>{status.into}</Path>
            </Around>
          )}
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <div
          role="progressbar"
          aria-label={about("running", what)}
          aria-valuenow={done}
          aria-valuemin={0}
          aria-valuemax={all}
          aria-valuetext={howFar(status)}
          className="h-1.5 overflow-hidden rounded-full bg-input"
        >
          <span className="block h-full rounded-full bg-primary" style={{ width: share }} />
        </div>
        <p className="tabular-nums">{howFar(status)}</p>
        <p className="text-muted-foreground">{t("export.goesOn")}</p>
      </div>
      {stop.isError && (
        <p role="alert" className="wrap-anywhere text-destructive">
          {withReason(t("export.stopFailed"), stop.error)}
        </p>
      )}
      <DialogFooter>
        <Button
          variant="outline"
          disabled={stop.isPending}
          onClick={() => stop.mutate({ id: status.id })}
        >
          {t("export.stop")}
        </Button>
        <Button autoFocus onClick={close}>
          {t("common.close")}
        </Button>
      </DialogFooter>
    </>
  );
}

function Done({ status, what }: { status: ExportStatus; what: string | null }) {
  const { as, folder, missing, unread } = status;
  const amount = howMuch(status);
  const lacks = [
    ...(missing > 0 ? [t("export.missing", { count: missing })] : []),
    ...(unread.length > 0 ? [whatIsUnread(unread)] : []),
  ];
  return (
    <>
      <DialogHeader>
        <DialogTitle className="mr-6 wrap-anywhere">{about("done", what)}</DialogTitle>
        <DialogDescription role="status" className="wrap-anywhere">
          {folder === null ? (
            t("export.inZip", { amount, zip: fileName(status) })
          ) : (
            <Around text={(at) => t("export.inFolder", { amount, folder: at })}>
              <Path>{folder}</Path>
            </Around>
          )}
        </DialogDescription>
      </DialogHeader>
      {lacks.length > 0 && (
        <p className="wrap-anywhere">
          {[...lacks, ...(as === "markdown" ? [t("export.pagesSaySo")] : [])].join(" ")}
        </p>
      )}
      <DialogFooter>
        <Button autoFocus onClick={close}>
          {t("export.finish")}
        </Button>
      </DialogFooter>
    </>
  );
}

function NotDone({ status, what }: { status: FollowedExport; what: string | null }) {
  const { state, why } = status;
  const failed = state === "failed";
  return (
    <>
      <DialogHeader>
        <DialogTitle className="mr-6 wrap-anywhere">
          {about(failed ? "failed" : "stopped", what)}
        </DialogTitle>
        <DialogDescription role={failed ? "alert" : "status"} className="wrap-anywhere">
          {why && <span className="text-destructive">{why}</span>} <WhatIsLeft status={status} />
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button variant="outline" onClick={close}>
          {t("common.close")}
        </Button>
        <Button
          autoFocus
          onClick={() => useExport.setState({ of: status.of, as: status.as, followed: null })}
        >
          {failed ? t("common.tryAgain") : t("export.startAgain")}
        </Button>
      </DialogFooter>
    </>
  );
}

/** Of one that stopped or failed, on the disk or in the browser: as much as is known of it. */
function WhatIsLeft({ status }: { status: FollowedExport }) {
  const { as, into, size, why, left, lost, name } = status;
  if (into === null) {
    if (size > 0) return t("export.zipBroken", { zip: fileName(status) });
    // Why it failed says as much.
    return why ? null : t("export.browserHasNothing");
  }
  if (left?.seen) {
    return (
      <Around text={(folder) => t("export.couldNotRemove", { folder })}>
        <Path>{left.folder}</Path>
      </Around>
    );
  }
  if (left) {
    return (
      <Around text={(folder) => t("export.maybeLeft", { folder })}>
        <Path>{left.folder}</Path>
      </Around>
    );
  }
  if (lost) return t(as === "loom" ? "export.maybeFileLeft" : "export.maybeLeftNamed", { name });
  return t("export.nothingLeft");
}

const Path = ({ children }: { children: string }) => (
  <span className="font-mono text-code wrap-anywhere select-text">{children}</span>
);
