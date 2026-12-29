// A file in a Page: one line with its name and size. A PDF opens in the browser, any
// other file is saved.

import { isPdf } from "@loom/contract";
import { sizeInWords, type FileAttrs } from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import { NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { CloudOff, FileText, FileX, Paperclip } from "lucide-react";
import { use, useEffect, useState } from "react";
import { useAttachment } from "../attachments/attachment-query.ts";
import { AttachmentServerContext } from "../attachments/attachment-server.ts";
import { notText } from "../find/drawn-text.ts";
import { AttachmentCorner } from "./attachment-corner.tsx";
import { tryAgain, type SendingTrouble } from "../attachments/sending.ts";
import { failedWords, missingWords, unsentWords } from "./attachment-words.ts";
import { useAttachedBlock } from "./use-attached-block.ts";

export function AttachedFileView({ editor, node, getPos }: ReactNodeViewProps) {
  const { id, name, size } = node.attrs as FileAttrs;
  const { state, share, trouble } = useAttachment(id, name);
  const server = use(AttachmentServerContext);
  const { editable, held } = useAttachedBlock({ editor, getPos });
  const opens = isPdf(name);
  const Sign = state === "missing" ? FileX : opens ? FileText : Paperclip;
  const takesLong = useTakesLong(state === "sending");
  const words = takesLong
    ? `${sizeInWords(size * share)} of ${sizeInWords(size)}`
    : state === "unsent"
      ? unsentWords
      : sizeInWords(size);
  const line =
    state === "missing" ? (
      <span className="file-name">{missingWords(name)}</span>
    ) : (
      <>
        <span className="file-name">{name}</span>
        <span {...notText} className="file-size">
          {words}
        </span>
      </>
    );
  return (
    <NodeViewWrapper data-name={name} data-attachment={id} data-state={state}>
      <div className="relative">
        {state === "here" ? (
          <a
            className="file-line"
            href={server.url(id, name, { save: !opens })}
            {...(opens ? { target: "_blank", rel: "noopener" } : { download: name })}
            title={opens ? "Open" : "Download"}
            draggable={false}
          >
            <Sign aria-hidden />
            {line}
          </a>
        ) : (
          <div className="file-line">
            <Sign aria-hidden />
            {line}
          </div>
        )}
        {state === "sending" && <SendingLine name={name} share={share} />}
        {editable && (
          <AttachmentCorner
            editor={editor}
            at={getPos}
            name={name}
            variant="ghost"
            open={held === "corner"}
          />
        )}
      </div>
      {trouble && <NotSent id={id} name={name} trouble={trouble} />}
    </NodeViewWrapper>
  );
}

/** Under one that isn't sent by itself: why, and the way to send it all the same. */
export function NotSent({
  id,
  name,
  trouble,
}: {
  id: string;
  name: string;
  trouble: SendingTrouble;
}) {
  const server = use(AttachmentServerContext);
  return (
    <div {...notText} role="status" className="not-sent">
      <CloudOff aria-hidden />
      <span>{failedWords[trouble]}</span>
      <Button
        variant="outline"
        size="xs"
        aria-label={`Try again to send ${name}`}
        onClick={() => tryAgain(server, id)}
      >
        Try again
      </Button>
    </div>
  );
}

/** Whether this has gone on for more than a second, as long as `SendingLine` waits (page.css). */
export function useTakesLong(goesOn: boolean): boolean {
  const [isLong, setIsLong] = useState(false);
  useEffect(() => {
    if (!goesOn) return;
    const timer = setTimeout(() => setIsLong(true), 1000);
    return () => {
      clearTimeout(timer);
      setIsLong(false);
    };
  }, [goesOn]);
  return goesOn && isLong;
}

/** How much of it has arrived. It shows only when that takes a while. */
export function SendingLine({ name, share }: { name: string; share: number }) {
  return (
    <div
      role="progressbar"
      aria-label={`Sending ${name}`}
      aria-valuenow={Math.round(share * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      className="sending-line"
    >
      <span style={{ width: `${share * 100}%` }} />
    </div>
  );
}
