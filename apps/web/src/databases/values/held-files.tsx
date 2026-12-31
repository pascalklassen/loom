// The files a row holds, side by side as signs: a picture small, any other by its name.

import { imageTypeOf, isPdf, type HeldFile } from "@loom/contract";
import { cn } from "@loom/ui/lib/class-names";
import { FileText, FileX, Paperclip } from "lucide-react";
import { useAttachment } from "../../attachments/attachment-query.ts";
import { wrapping } from "./wrapping.ts";

/** A picture small, or the sign of what else it is. */
export function FileSign({
  file: { id, name },
  large = false,
}: {
  file: HeldFile;
  large?: boolean;
}) {
  const { state, url } = useAttachment(id, name);
  if (url && imageTypeOf(name)) {
    return (
      <img
        src={url}
        alt=""
        loading="lazy"
        draggable={false}
        className={cn("shrink-0 rounded-sm border object-cover", large ? "size-8" : "size-5.5")}
      />
    );
  }
  const Sign = state === "missing" ? FileX : isPdf(name) ? FileText : Paperclip;
  return (
    <Sign
      aria-hidden
      className={cn("shrink-0 text-muted-foreground", large ? "mx-2 size-4" : "size-3.5")}
    />
  );
}

/** All of them; `named` says what pictures are called too. */
export function HeldFiles({
  files,
  named = false,
}: {
  files: readonly HeldFile[];
  named?: boolean;
}) {
  const saysName = ({ name }: HeldFile) => named || !imageTypeOf(name);
  return files.map((file) => (
    <span
      key={file.id}
      className={cn("flex items-center gap-1.5", saysName(file) ? "min-w-0" : "shrink-0")}
    >
      <FileSign file={file} />
      {saysName(file) && <span className={cn("truncate", wrapping)}>{file.name}</span>}
    </span>
  ));
}
