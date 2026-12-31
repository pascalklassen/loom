// A Page's cover as it is drawn: the picture or the colours across its top. A picture is cut
// to the strip, and the cover says which part of it shows. Also as a small sample, where a
// chat or the history says what a cover was.

import type { CoverHeight, PageCover } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { CloudOff, ImageOff } from "lucide-react";
import type { ReactEventHandler, Ref } from "react";
import { useAttachment } from "../attachments/attachment-query.ts";
import { missingWords, unsentWords } from "../attachments/attachment-words.ts";
import { notText } from "../find/drawn-text.ts";
import { NotSent, SendingLine } from "./attached-file-view.tsx";
import { gradientImage } from "./cover-gradients.ts";

/** On a phone less of the first screen goes to it. */
const heights: Record<CoverHeight, string> = {
  low: "h-26 md:h-40",
  medium: "h-38 md:h-62",
  high: "h-56 md:h-90",
};

export function CoverStrip({
  cover,
  ref,
  onLoad,
}: {
  cover: PageCover;
  /** The picture. */
  ref?: Ref<HTMLImageElement>;
  onLoad?: ReactEventHandler<HTMLImageElement>;
}) {
  const { of, height, at } = cover;
  return (
    <div className={cn("w-full overflow-hidden", heights[height])}>
      {of.type === "gradient" ? (
        <Gradient of={of} />
      ) : (
        <Picture key={of.id} of={of} at={at} ref={ref} onLoad={onLoad} />
      )}
    </div>
  );
}

function Gradient({ of }: { of: Extract<PageCover["of"], { type: "gradient" }> }) {
  return (
    <div
      role="img"
      aria-label={t("pages.cover.name")}
      className="size-full"
      style={{ backgroundImage: gradientImage(of) }}
    />
  );
}

function Picture({
  of: { id, name },
  at,
  ref,
  onLoad,
}: {
  of: Extract<PageCover["of"], { type: "picture" }>;
  at: number;
  ref?: Ref<HTMLImageElement> | undefined;
  onLoad?: ReactEventHandler<HTMLImageElement> | undefined;
}) {
  const { state, url, share, trouble } = useAttachment(id, name);
  if (url === null) {
    return (
      <div className="flex size-full items-center justify-center gap-2 bg-card px-4 text-row text-muted-foreground">
        <ImageOff aria-hidden className="size-4 shrink-0" />
        <p {...notText}>{state === "missing" ? missingWords(name) : unsentWords()}</p>
      </div>
    );
  }
  return (
    <>
      <img
        ref={ref}
        src={url}
        alt={t("pages.cover.name")}
        draggable={false}
        decoding="async"
        className="size-full bg-card object-cover select-none"
        style={{ objectPosition: `50% ${at}%` }}
        onLoad={onLoad}
      />
      {state === "sending" && <SendingLine name={name} share={share} />}
      {state === "unsent" && (
        <span {...notText} role="status" className="unsent-tag">
          <CloudOff aria-hidden />
          {unsentWords()}
        </span>
      )}
      {trouble && (
        <div className="cover-trouble">
          <NotSent id={id} name={name} trouble={trouble} />
        </div>
      )}
    </>
  );
}

/** Who took a photo from Pexels, with the way to it there. It has a ground of its own, as the photo's colours are any. */
export function CoverCredit({ of }: { of: PageCover["of"] }) {
  if (of.type !== "picture" || !of.by) return null;
  return (
    <Button asChild variant="on-picture" size="xs" className="max-w-full min-w-0 shrink">
      <a {...notText} href={of.by.page} target="_blank" rel="noreferrer">
        <span className="truncate">{t("photos.credit", { name: of.by.name })}</span>
      </a>
    </Button>
  );
}

/** As small as a word, in the line that says how a cover was or is. */
export function CoverSample({ cover: { of, at } }: { cover: PageCover }) {
  const shape = "inline-block h-8 w-24 max-w-full rounded-md align-middle";
  if (of.type === "gradient") {
    return (
      <span
        role="img"
        aria-label={t("pages.cover.aGradient")}
        className={shape}
        style={{ backgroundImage: gradientImage(of) }}
      />
    );
  }
  return <SamplePicture of={of} at={at} className={shape} />;
}

function SamplePicture({
  of: { id, name },
  at,
  className,
}: {
  of: Extract<PageCover["of"], { type: "picture" }>;
  at: number;
  className: string;
}) {
  const { url } = useAttachment(id, name);
  if (url === null) return <span>{name}</span>;
  return (
    <img
      src={url}
      alt={name}
      className={cn(className, "object-cover")}
      style={{ objectPosition: `50% ${at}%` }}
    />
  );
}
