// Files: pictures small and others by name, over a list of them with a way to add more.
// They are dropped and pasted on the value too.

import { attachmentServedAs, type HeldFile } from "@loom/contract";
import { filesHeld } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Panel } from "@loom/ui/components/panel";
import { cn } from "@loom/ui/lib/class-names";
import { Plus, X } from "lucide-react";
import { use, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useAttachment } from "../../attachments/attachment-query.ts";
import { AttachmentServerContext } from "../../attachments/attachment-server.ts";
import { failedWords, missingWords, unsentWords } from "../../attachments/attachment-words.ts";
import { SendAgain } from "../../attachments/send-again.tsx";
import { useFilesOf, useTakesFiles } from "./adding-files.ts";
import { FileSign, HeldFiles } from "./held-files.tsx";
import type { ValueProps } from "./row-value.tsx";
import { ValueButton } from "./value-button.tsx";

export function FilesValue(props: ValueProps) {
  const { property, value, label, spot, empty } = props;
  const [at, setAt] = useState<HTMLElement | null>(null);
  const files = filesHeld(value);
  const { adding, add, takeOut } = useFilesOf(props);
  const { isOver, takes } = useTakesFiles(add);
  return (
    <>
      <ValueButton
        label={label}
        words={files.map(({ name }) => name).join(", ")}
        spot={spot}
        empty={empty}
        aria-haspopup="dialog"
        aria-expanded={at !== null}
        data-over={isOver || undefined}
        onClick={(event) => setAt(event.currentTarget)}
        {...takes}
      >
        {files.length > 0 && <HeldFiles files={files} />}
      </ValueButton>
      {at && (
        <Panel
          open
          kind="value"
          anchor={at}
          title={property.name}
          label={label}
          onClose={() => flushSync(() => setAt(null))}
        >
          <Files files={files} adding={adding} add={add} takeOut={takeOut} />
        </Panel>
      )}
    </>
  );
}

function Files({
  files,
  adding,
  add,
  takeOut,
}: { files: readonly HeldFile[] } & Pick<
  ReturnType<typeof useFilesOf>,
  "adding" | "add" | "takeOut"
>) {
  const { isOver, takes } = useTakesFiles(add);
  const picker = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <div
      className={cn("flex flex-col gap-1.5 rounded-lg", isOver && "ring-2 ring-ring")}
      {...takes}
    >
      {files.length > 0 && (
        <ul
          aria-label={t("databases.cell.filesNow")}
          className="-mx-2 flex flex-col border-b px-2 pb-1.5"
        >
          {files.map((file) => (
            <FileLine
              key={file.id}
              file={file}
              takeOut={() => {
                takeOut(file.id);
                // What was pressed goes with it.
                button.current?.focus();
              }}
            />
          ))}
        </ul>
      )}
      {adding.length > 0 && (
        <p role="status" className="px-2 text-xs text-muted-foreground">
          {adding.length === 1
            ? t("pages.attached.adding", { name: adding[0]! })
            : t("pages.attached.addingFiles", { count: adding.length })}
        </p>
      )}
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        onChange={({ currentTarget }) => {
          void add([...(currentTarget.files ?? [])]);
          currentTarget.value = "";
        }}
      />
      <Button
        ref={button}
        autoFocus
        variant="ghost"
        className="justify-start"
        onClick={() => picker.current?.click()}
      >
        <Plus />
        {t("databases.cell.addFiles")}
      </Button>
      <p className="px-2 pb-1 text-xs text-muted-foreground touch:hidden">
        {t("databases.cell.dropFiles")}
      </p>
    </div>
  );
}

/** One file: the way to open or save it, what became of it on its way, and the way out. */
function FileLine({ file, takeOut }: { file: HeldFile; takeOut: () => void }) {
  const { id, name } = file;
  const server = use(AttachmentServerContext);
  const { state, share, trouble } = useAttachment(id, name);
  const { opens } = attachmentServedAs(name);
  const says = trouble
    ? failedWords(trouble)
    : state === "unsent"
      ? unsentWords()
      : state === "sending"
        ? t("databases.cell.sentSoFar", { share: Math.floor(share * 100) })
        : null;
  const line = "flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-lg px-1 text-strong";
  return (
    <li>
      <div className="flex items-center">
        {state === "here" ? (
          <a
            href={server.url(id, name, { save: !opens })}
            {...(opens ? { target: "_blank", rel: "noopener" } : { download: name })}
            title={opens ? t("common.open") : t("pages.attached.download")}
            draggable={false}
            className={cn(
              line,
              "outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11",
            )}
          >
            <FileSign file={file} large />
            <span className="min-w-0 truncate">{name}</span>
          </a>
        ) : (
          <span className={line}>
            <FileSign file={file} large />
            <span className={cn("min-w-0", state === "missing" ? "wrap-anywhere" : "truncate")}>
              {state === "missing" ? missingWords(name) : name}
            </span>
          </span>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("databases.cell.takeOutFile", { file: name })}
          title={t("databases.cell.takeOut")}
          onClick={takeOut}
        >
          <X />
        </Button>
      </div>
      {says && (
        <p
          role="status"
          className="flex items-center gap-2 pb-1 pl-11 text-xs text-muted-foreground"
        >
          {says}
          {trouble && <SendAgain id={id} name={name} />}
        </p>
      )}
    </li>
  );
}
