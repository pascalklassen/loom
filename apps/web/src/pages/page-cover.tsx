// A Page's cover, over its title, with what the person can do to it there: pick one, change
// it, and drag a picture until the right part of it shows. Each is one change in the Page's
// history (docs/adr/0017-a-page-style-is-values-not-css.md).

import type { Page, PageCover, Photo } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import { Image } from "lucide-react";
import { use, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { AttachmentServerContext } from "../attachments/attachment-server.ts";
import { NotAddedError, prepareFile } from "../attachments/prepare-file.ts";
import { blockGoes, sendAttachment } from "../attachments/sending.ts";
import { PhotoServerContext } from "../photos/photo-server.ts";
import { CoverPanel } from "./cover-panel.tsx";
import { CoverCredit, CoverStrip } from "./cover-strip.tsx";
import { setLook } from "./page-changes.ts";

/** What a file waits for that is on its way into a cover, beside those in the Page's text. */
const placeOf = (pageId: string) => `cover:${pageId}`;

/** Shown while the pointer or the focus is near, and always under touch. */
const onHover =
  "opacity-0 group-focus-within/head:opacity-100 group-hover/head:opacity-100 has-[[aria-expanded=true]]:opacity-100 touch:opacity-100";

/** The strip that goes over the Page, and the button for a first one, which stands beside its icon. */
export function usePageCover(page: Page): { strip: ReactNode; add: ReactNode } {
  const queryClient = useQueryClient();
  const server = use(AttachmentServerContext);
  const photos = use(PhotoServerContext);
  const [open, setOpen] = useState(false);
  /** Which stands there now: a first cover takes the one away and brings the other. */
  const [adds, setAdds] = useState<HTMLButtonElement | null>(null);
  const [changes, setChanges] = useState<HTMLButtonElement | null>(null);
  const cover = page.style?.cover;

  const pick = async (next: PageCover | null) => {
    const before = cover?.of;
    const done = await setLook(queryClient, page, [{ part: "cover", to: next }]);
    const gone = done ? before : next?.of;
    const stays = done ? next?.of : before;
    if (gone?.type !== "picture") return;
    if (stays?.type === "picture" && stays.id === gone.id) return;
    blockGoes(gone.id, placeOf(page.id));
  };
  const pickPicture = async (given: File) => {
    try {
      const { type, attrs, file } = await prepareFile(given);
      if (type !== "picture") {
        toast.error(t("pages.cover.noPicture", { name: given.name }));
        return;
      }
      const { id, name } = attrs;
      sendAttachment(server, id, file, { pageId: placeOf(page.id), name });
      const of = { type: "picture", id, name } as const;
      await pick({ of, height: cover?.height ?? "medium", at: 50 });
    } catch (error) {
      if (!(error instanceof NotAddedError)) console.error(error);
      toast.error(
        error instanceof NotAddedError
          ? error.message
          : t("pages.attached.addFailed", { name: given.name }),
      );
    }
  };

  const pickPhoto = async (photo: Photo) => {
    const taken = await photos.take(photo.id).catch(() => null);
    if (!taken) {
      toast.error(t("photos.notTaken"));
      return;
    }
    const { id, name, by } = taken;
    const of = { type: "picture", id, name, by } as const;
    await pick({ of, height: cover?.height ?? "medium", at: 50 });
  };

  if (page.locked) return { strip: cover && <StillCover cover={cover} />, add: null };
  return {
    strip: (
      <>
        {cover && (
          <Cover
            cover={cover}
            panelOpen={open}
            button={setChanges}
            onChange={() => setOpen(true)}
            onMoved={(at) => void pick({ ...cover, at })}
          />
        )}
        <CoverPanel
          open={open}
          anchor={changes ?? adds}
          cover={cover}
          onPick={(next) => void pick(next)}
          onPicture={(file) => void pickPicture(file)}
          onPhoto={pickPhoto}
          onClose={() => setOpen(false)}
        />
      </>
    ),
    add: !cover && (
      <span className={onHover}>
        <Button
          ref={setAdds}
          variant="toggle"
          size="sm"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          <Image data-icon="inline-start" />
          {t("pages.cover.add")}
        </Button>
      </span>
    ),
  };
}

/** A locked Page's: only who took a photo can be pressed. */
const StillCover = ({ cover }: { cover: PageCover }) => (
  <div className="page-cover relative">
    <CoverStrip cover={cover} />
    <div className="absolute right-3 bottom-3 flex max-w-[calc(100%-6rem)]">
      <CoverCredit of={cover.of} />
    </div>
  </div>
);

function Cover({
  cover,
  panelOpen,
  button,
  onChange,
  onMoved,
}: {
  cover: PageCover;
  panelOpen: boolean;
  button: (button: HTMLButtonElement | null) => void;
  onChange: () => void;
  onMoved: (at: number) => void;
}) {
  const picture = useRef<HTMLImageElement>(null);
  const reposition = useRef<HTMLButtonElement>(null);
  /** Where it is dragged to, until that is kept. */
  const [at, setAt] = useState<number | null>(null);
  /** Whether more of the picture is there than shows. */
  const [isHigher, setIsHigher] = useState(false);
  const measure = () => setIsHigher(roomOf(picture.current) > 0);
  const leave = () => {
    setAt(null);
    requestAnimationFrame(() => reposition.current?.focus());
  };
  return (
    <div className="page-cover group/head relative">
      <CoverStrip cover={at === null ? cover : { ...cover, at }} ref={picture} onLoad={measure} />
      {at !== null ? (
        <Moving
          at={at}
          picture={() => picture.current}
          onMove={setAt}
          onKeep={() => {
            if (at !== cover.at) onMoved(at);
            leave();
          }}
          onLeave={leave}
        />
      ) : (
        <div className="absolute right-3 bottom-3 flex max-w-[calc(100%-6rem)] flex-wrap items-end justify-end gap-1">
          <div className={cn("flex gap-1", onHover)}>
            {cover.of.type === "picture" && isHigher && (
              // Under touch nothing is dragged: the panel has its top, its middle and its bottom.
              <Button
                ref={reposition}
                variant="on-picture"
                size="sm"
                className="touch:hidden"
                onClick={() => setAt(cover.at)}
              >
                {t("pages.cover.reposition")}
              </Button>
            )}
            <Button
              ref={button}
              variant="on-picture"
              size="sm"
              aria-haspopup="dialog"
              aria-expanded={panelOpen}
              onClick={onChange}
            >
              {t("pages.cover.change")}
            </Button>
          </div>
          <CoverCredit of={cover.of} />
        </div>
      )}
    </div>
  );
}

/** How many pixels of the picture lie above and below its strip. */
function roomOf(picture: HTMLImageElement | null): number {
  if (!picture?.naturalWidth) return 0;
  const { width, height } = picture.getBoundingClientRect();
  return Math.max(0, (picture.naturalHeight / picture.naturalWidth) * width - height);
}

const within = (at: number) => Math.round(Math.min(100, Math.max(0, at)));

/** Over the picture while it is dragged. The arrows move it too. */
function Moving({
  at,
  picture,
  onMove,
  onKeep,
  onLeave,
}: {
  at: number;
  picture: () => HTMLImageElement | null;
  onMove: (at: number) => void;
  onKeep: () => void;
  onLeave: () => void;
}) {
  const area = useRef<HTMLDivElement>(null);
  const start = useRef<{ y: number; at: number; room: number } | null>(null);
  useEffect(() => area.current?.focus(), []);
  const onKeyDown = (event: KeyboardEvent) => {
    const by = { ArrowUp: -5, ArrowDown: 5, Home: -100, End: 100 }[event.key];
    if (by !== undefined) onMove(within(at + by));
    else if (event.key === "Enter") onKeep();
    else return;
    event.preventDefault();
  };
  return (
    <div
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onLeave();
      }}
    >
      <div
        ref={area}
        role="slider"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label={t("pages.cover.shows")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={at}
        className="absolute inset-0 cursor-ns-resize outline-none focus-visible:inset-ring-3 focus-visible:inset-ring-ring"
        onKeyDown={onKeyDown}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          start.current = { y: event.clientY, at, room: roomOf(picture()) };
        }}
        onPointerMove={(event) => {
          if (!start.current || start.current.room === 0) return;
          const { y, at: from, room } = start.current;
          onMove(within(from - ((event.clientY - y) / room) * 100));
        }}
        onPointerUp={() => (start.current = null)}
        onPointerCancel={() => (start.current = null)}
      />
      <p className="pointer-events-none absolute inset-x-0 top-1/2 mx-auto w-fit -translate-y-1/2 rounded-md bg-popover px-2 py-1 text-xs text-popover-foreground">
        {t("pages.cover.drag")}
      </p>
      <div className="absolute right-3 bottom-3 flex gap-1">
        <Button variant="on-picture" size="sm" onClick={onLeave}>
          {t("common.cancel")}
        </Button>
        <Button size="sm" onClick={onKeep}>
          {t("pages.cover.keep")}
        </Button>
      </div>
    </div>
  );
}
