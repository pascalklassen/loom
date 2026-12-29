// "Export…": what comes out and where it goes, then how far it is, then where it lies.
// Loom's server makes it, one at a time, so it goes on when this is closed.

import { counted, exportFileUrl, type ExportOf, type ExportStatus } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@loom/ui/components/dialog";
import { toast } from "@loom/ui/components/sonner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FolderOpen, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { couldnt, whyFailed } from "../failure.ts";
import { host } from "../host.ts";
import { orpc } from "../rpc/client.ts";
import { useKnown } from "../shell/trail.ts";
import { knownNow } from "../trash/deleting.ts";
import { pagesInside } from "../trash/trash-words.ts";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import { exportQuery } from "./export-query.ts";
import { began, heardOf, useExport, type FollowedExport } from "./export-store.ts";
import {
  howFar,
  howMuch,
  leavesTemplates,
  pagesIn,
  whatIsMissing,
  whatIsUnread,
  whatItIs,
  zipName,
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
function sayItEnded(status: ExportStatus, what: string): void {
  if (status.state === "done") {
    toast.success(`Exported ${what}`, {
      description: (
        <>
          <span className="block wrap-anywhere">
            {status.folder ?? `${zipName(status)}, among your downloads`}
          </span>
          {status.missing > 0 && <span className="block">{whatIsMissing(status.missing)}</span>}
          {status.unread.length > 0 && (
            <span className="block wrap-anywhere">{whatIsUnread(status.unread)}</span>
          )}
        </>
      ),
    });
  } else if (status.state === "failed") {
    toast.error(`Couldn't export ${what}`, { description: status.why, duration: Infinity });
  }
}

/** Where it would have gone, had there not been a folder by its name. */
interface Taken {
  /** The folder picked. */
  into: string;
  /** What is there already. */
  folder: string;
  /** A name nothing has yet. */
  free: string;
}

function useStart(of: ExportOf) {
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
      if (status.into === null) saveFile(exportFileUrl(status.id), zipName(status));
    },
  });
  const choose = async () => {
    const folder = await host.pickFolder().catch(() => null);
    if (folder) start.mutate({ of, folder });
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
  const { start, choose, taken } = useStart(of);
  const looking = useAfter(start.isPending, spinnerAfterMs);
  const waits = !known || start.isPending;
  const count = pagesIn(of, all);
  const problem = start.isError && (
    <p role="alert" className="wrap-anywhere text-destructive">
      {whyFailed(start.error)}
    </p>
  );
  if (taken) {
    const name = taken.folder.split(/[/\\]/).pop();
    return (
      <>
        <DialogHeader>
          <DialogTitle className="mr-6 wrap-anywhere">“{name}” is there already</DialogTitle>
          <DialogDescription className="wrap-anywhere">
            <Path>{taken.folder}</Path> stays as it is. The new folder would be “{taken.free}”.
          </DialogDescription>
        </DialogHeader>
        {problem}
        <DialogFooter className="min-w-0">
          <Button variant="outline" disabled={waits} onClick={() => void choose()}>
            Another folder…
          </Button>
          <Button
            autoFocus
            className="max-w-full min-w-0 shrink"
            disabled={waits}
            onClick={() => start.mutate({ of, folder: taken.into, anyName: true })}
          >
            {looking && <LoaderCircle className="animate-spin" />}
            <span className="truncate">Export as “{taken.free}”</span>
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
        <DialogTitle className="mr-6 wrap-anywhere">Export {whatItIs(of, all)}</DialogTitle>
        <DialogDescription>
          {of.kind === "page"
            ? `The Page${count > 1 ? ` and ${pagesInside(count - 1)}` : ""} as Markdown, to read without Loom.`
            : `${counted(count, "Page")} as Markdown, to read without Loom.`}
        </DialogDescription>
      </DialogHeader>
      <ul className="flex list-disc flex-col gap-1 pl-4 marker:text-muted-foreground">
        <li>A file for each Page, with links from one to another</li>
        <li>Pictures and files, in a folder of their own</li>
        <li>A table and a CSV for each Database</li>
        {of.kind === "page" && leavesTemplates(of, all) && <li>No Templates</li>}
        {of.kind !== "page" && (
          <li>
            No chats, no code, no Templates, no notes on what Workspaces changed, and nothing from
            the Trash
          </li>
        )}
      </ul>
      {!toFolder && (
        <p className="text-muted-foreground">Your browser saves it all as one zip file.</p>
      )}
      {problem}
      <DialogFooter>
        <Button variant="outline" onClick={close}>
          Cancel
        </Button>
        <Button
          autoFocus
          disabled={waits}
          onClick={() => (toFolder ? void choose() : start.mutate({ of }))}
        >
          <Icon className={looking ? "animate-spin" : undefined} />
          {toFolder ? "Choose a folder…" : "Save the zip file"}
        </Button>
      </DialogFooter>
    </>
  );
}

function Followed({ status, what }: { status: FollowedExport; what: string }) {
  switch (status.state) {
    case "running":
      return <Running status={status} what={what} />;
    case "done":
      return <Done status={status} what={what} />;
    default:
      return <NotDone status={status} what={what} />;
  }
}

function Running({ status, what }: { status: ExportStatus; what: string }) {
  const stop = useMutation(orpc.export.stop.mutationOptions());
  const { done, all } = status.pages;
  const share = `${Math.round((done / all) * 100)}%`;
  return (
    <>
      <DialogHeader>
        <DialogTitle className="mr-6 wrap-anywhere">Exporting {what}</DialogTitle>
        <DialogDescription className="wrap-anywhere">
          {status.into === null ? (
            <>Your browser saves it as {zipName(status)}.</>
          ) : (
            <>
              Into <Path>{status.into}</Path>
            </>
          )}
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <div
          role="progressbar"
          aria-label={`Exporting ${what}`}
          aria-valuenow={done}
          aria-valuemin={0}
          aria-valuemax={all}
          aria-valuetext={howFar(status)}
          className="h-1.5 overflow-hidden rounded-full bg-input"
        >
          <span className="block h-full rounded-full bg-primary" style={{ width: share }} />
        </div>
        <p className="tabular-nums">{howFar(status)}</p>
        <p className="text-muted-foreground">It goes on when you close this.</p>
      </div>
      {stop.isError && (
        <p role="alert" className="wrap-anywhere text-destructive">
          {couldnt("stop it", stop.error)}
        </p>
      )}
      <DialogFooter>
        <Button
          variant="outline"
          disabled={stop.isPending}
          onClick={() => stop.mutate({ id: status.id })}
        >
          Stop
        </Button>
        <Button autoFocus onClick={close}>
          Close
        </Button>
      </DialogFooter>
    </>
  );
}

function Done({ status, what }: { status: ExportStatus; what: string }) {
  const { folder, missing, unread } = status;
  const lacks = [
    ...(missing > 0 ? [whatIsMissing(missing)] : []),
    ...(unread.length > 0 ? [whatIsUnread(unread)] : []),
  ];
  return (
    <>
      <DialogHeader>
        <DialogTitle className="mr-6 wrap-anywhere">Exported {what}</DialogTitle>
        <DialogDescription role="status" className="wrap-anywhere">
          {howMuch(status)}, in{" "}
          {folder === null ? `${zipName(status)}, among your downloads` : <Path>{folder}</Path>}
        </DialogDescription>
      </DialogHeader>
      {lacks.length > 0 && (
        <p className="wrap-anywhere">{lacks.join(" ")} The Pages say so in their place.</p>
      )}
      <DialogFooter>
        <Button autoFocus onClick={close}>
          Done
        </Button>
      </DialogFooter>
    </>
  );
}

function NotDone({ status, what }: { status: FollowedExport; what: string }) {
  const { state, why } = status;
  const failed = state === "failed";
  return (
    <>
      <DialogHeader>
        <DialogTitle className="mr-6 wrap-anywhere">
          {failed ? `Couldn't export ${what}` : `Stopped exporting ${what}`}
        </DialogTitle>
        <DialogDescription role={failed ? "alert" : "status"} className="wrap-anywhere">
          {why && <span className="text-destructive">{why}</span>} <WhatIsLeft status={status} />
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button variant="outline" onClick={close}>
          Close
        </Button>
        <Button autoFocus onClick={() => useExport.setState({ of: status.of, followed: null })}>
          {failed ? "Try again" : "Start again"}
        </Button>
      </DialogFooter>
    </>
  );
}

/** Of one that stopped or failed, on the disk or in the browser: as much as is known of it. */
function WhatIsLeft({ status }: { status: FollowedExport }) {
  const { into, size, why, left, lost, name } = status;
  if (into === null) {
    if (size > 0) return <>What your browser has of {zipName(status)} doesn't open.</>;
    // Why it failed says as much.
    return why ? null : <>Your browser has nothing of it.</>;
  }
  if (left?.seen) {
    return (
      <>
        What was written so far couldn't be removed. It is in <Path>{left.folder}</Path>
      </>
    );
  }
  if (left) {
    return (
      <>
        If <Path>{left.folder}</Path> is left, you can delete it.
      </>
    );
  }
  if (lost) return <>If a folder “{name} (unfinished)” is left, you can delete it.</>;
  return <>Nothing of it is left in the folder.</>;
}

const Path = ({ children }: { children: string }) => (
  <span className="font-mono text-code wrap-anywhere select-text">{children}</span>
);
