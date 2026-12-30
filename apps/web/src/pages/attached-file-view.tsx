// A file in a Page: one line with its name and size. A PDF opens in the browser, any
// other file is saved.

import { isPdf } from "@loom/contract";
import { t } from "@loom/language";
import { sizeInWords, type FileAttrs } from "@loom/pages";
import { NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { CloudOff, FileText, FileX, Paperclip } from "lucide-react";
import { use } from "react";
import { useAttachment } from "../attachments/attachment-query.ts";
import { AttachmentServerContext } from "../attachments/attachment-server.ts";
import { failedWords, missingWords, unsentWords } from "../attachments/attachment-words.ts";
import { SendAgain } from "../attachments/send-again.tsx";
import type { SendingTrouble } from "../attachments/sending.ts";
import { useTakesLong } from "../attachments/use-takes-long.ts";
import { notText } from "../find/drawn-text.ts";
import { AttachmentCorner } from "./attachment-corner.tsx";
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
    ? t("pages.attached.sentOf", { sent: sizeInWords(size * share), size: sizeInWords(size) })
    : state === "unsent"
      ? unsentWords()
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
            title={opens ? t("common.open") : t("pages.attached.download")}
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
  return (
    <div {...notText} role="status" className="not-sent">
      <CloudOff aria-hidden />
      <span>{failedWords(trouble)}</span>
      <SendAgain id={id} name={name} />
    </div>
  );
}

/** How much of it has arrived. It shows only when that takes a while. */
export function SendingLine({ name, share }: { name: string; share: number }) {
  return (
    <div
      role="progressbar"
      aria-label={t("pages.attached.sending", { name })}
      aria-valuenow={Math.round(share * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      className="sending-line"
    >
      <span style={{ width: `${share * 100}%` }} />
    </div>
  );
}
