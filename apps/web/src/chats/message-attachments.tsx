// The pictures and files of a message, above its words: each picture small, and large
// once it is clicked, then a line for each file. A PDF opens in the browser, any other
// file is saved.

import { isPdf, type SentAttachment } from "@loom/contract";
import { t } from "@loom/language";
import { sizeInWords } from "@loom/pages";
import { FileText, FileX, ImageOff, Paperclip } from "lucide-react";
import { use } from "react";
import { useAttachment } from "../attachments/attachment-query.ts";
import { AttachmentServerContext } from "../attachments/attachment-server.ts";
import { ShownLarge } from "../attachments/shown-large.tsx";
import { notText } from "../find/drawn-text.ts";
import { missingWords, unsentWords } from "../attachments/attachment-words.ts";

type SentPicture = SentAttachment & { width: number; height: number };
const isPicture = (sent: SentAttachment): sent is SentPicture =>
  sent.width !== undefined && sent.height !== undefined;

export function MessageAttachments({ attachments }: { attachments: readonly SentAttachment[] }) {
  const pictures = attachments.filter(isPicture);
  const files = attachments.filter((sent) => !isPicture(sent));
  if (attachments.length === 0) return null;
  return (
    <div {...notText} className="flex flex-col gap-1.5 py-1 whitespace-normal">
      {pictures.length > 0 && (
        <ul aria-label={t("chats.said.pictures")} className="flex flex-wrap gap-1.5">
          {pictures.map((sent) => (
            <li
              key={sent.id}
              // On a phone two stand side by side.
              className={pictures.length > 1 ? "max-w-full max-sm:max-w-[calc(50%-0.1875rem)]" : ""}
            >
              <Picture sent={sent} alone={pictures.length === 1} />
            </li>
          ))}
        </ul>
      )}
      {files.length > 0 && (
        <ul aria-label={t("chats.said.files")} className="flex flex-col">
          {files.map((sent) => (
            <li key={sent.id}>
              <FileLine sent={sent} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** At most so wide and high, in pixels, and never so small that a thumb misses it. */
const most = { alone: { width: 320, height: 256 }, among: { width: 200, height: 112 } };
const least = 44;

function Picture({ sent, alone }: { sent: SentPicture; alone: boolean }) {
  const { id, name, width, height } = sent;
  const { state, url } = useAttachment(id, name);
  if (url === null) {
    return (
      <p className="flex items-center gap-2 text-row text-muted-foreground">
        <ImageOff aria-hidden className="size-4 shrink-0" />
        {state === "missing" ? missingWords(name) : `${name}: ${unsentWords()}`}
      </p>
    );
  }
  const room = most[alone ? "alone" : "among"];
  const scale = Math.min(1, room.width / width, room.height / height);
  const shown = {
    width: Math.max(least, Math.round(width * scale)),
    height: Math.max(least, Math.round(height * scale)),
  };
  return (
    <ShownLarge
      name={name}
      large={<img className="picture-large" src={url} alt={name} width={width} height={height} />}
    >
      <button
        type="button"
        title={t("chats.said.showLarge")}
        className="block max-w-full cursor-zoom-in rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <img
          src={url}
          alt={name}
          style={{ width: shown.width, aspectRatio: `${shown.width} / ${shown.height}` }}
          decoding="async"
          draggable={false}
          className="min-h-11 max-w-full rounded-lg bg-muted object-cover"
        />
      </button>
    </ShownLarge>
  );
}

function FileLine({ sent: { id, name, size } }: { sent: SentAttachment }) {
  const { state } = useAttachment(id, name);
  const server = use(AttachmentServerContext);
  const opens = isPdf(name);
  if (state === "missing") {
    return (
      <p className="flex items-center gap-2 text-row text-muted-foreground">
        <FileX aria-hidden className="size-4 shrink-0" />
        {missingWords(name)}
      </p>
    );
  }
  const Sign = opens ? FileText : Paperclip;
  return (
    <a
      href={server.url(id, name, { save: !opens })}
      {...(opens ? { target: "_blank", rel: "noopener" } : { download: name })}
      title={opens ? t("common.open") : t("pages.attached.download")}
      draggable={false}
      className="-mx-1.5 flex min-h-7 items-center gap-2 rounded-lg px-1.5 text-row text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11"
    >
      <Sign aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0">{name}</span>
      <span className="ml-auto shrink-0 pl-2 text-2xs text-muted-foreground tabular-nums">
        {sizeInWords(size)}
      </span>
    </a>
  );
}
