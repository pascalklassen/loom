// An image, as an image tab shows it: a plain <img>, no library. It opens
// fitted to the tab, never above its actual size; the header zooms it in and
// out, back to fit, or to its actual size. The image itself takes the keys too
// once focused: + and - zoom, 0 is the actual size, F fits it.

import { inPercent, t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";

/** The zoom steps, as fractions of the actual size. */
export const zoomSteps = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8] as const;

/** Fitted to the tab, or a fraction of the actual size. */
export type Zoom = "fit" | number;

interface Size {
  width: number;
  height: number;
}

/** The room around the image inside its viewport (`p-4`, both sides). */
const gutter = 32;

export function ImageView({
  src,
  path,
  zoom: given,
  onZoom,
}: {
  src: string;
  path: string;
  /** The zoom, when the caller keeps it (an image tab, in its params); else the view keeps its own. */
  zoom?: Zoom;
  onZoom?: (zoom: Zoom) => void;
}) {
  const [own, setOwn] = useState<Zoom>("fit");
  const zoom = given ?? own;
  const setZoom = onZoom ?? setOwn;
  const [natural, setNatural] = useState<Size | null>(null);
  // The address that didn't load: a new one (the file changed) tries again.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = failedSrc === src;
  const viewport = useRef<HTMLDivElement>(null);
  const room = useRoom(viewport);

  const fit =
    natural && room
      ? Math.min(
          1,
          Math.max(room.width - gutter, 1) / natural.width,
          Math.max(room.height - gutter, 1) / natural.height,
        )
      : 1;
  const scale = zoom === "fit" ? fit : zoom;
  const smallest = zoomSteps[0];
  const largest = zoomSteps[zoomSteps.length - 1]!;
  const zoomIn = () => setZoom(zoomSteps.find((step) => step > scale + 0.001) ?? largest);
  const zoomOut = () => setZoom(zoomSteps.findLast((step) => step < scale - 0.001) ?? smallest);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const act: Record<string, () => void> = {
      "+": zoomIn,
      "=": zoomIn,
      "-": zoomOut,
      _: zoomOut,
      "0": () => setZoom(1),
      f: () => setZoom("fit"),
      F: () => setZoom("fit"),
    };
    const action = act[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  };

  const loaded = natural !== null && !failed;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-9 shrink-0 items-center gap-2 max-md:flex-wrap max-md:gap-y-0 max-md:pt-1.5 border-b px-3">
        <span className="min-w-0 truncate font-mono text-xs text-strong">{path}</span>
        {loaded && (
          <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">
            {natural.width} × {natural.height}
          </span>
        )}
        {/* On a phone the actions sit on a line of their own, under the path. */}
        <span className="flex-1 max-md:basis-full" />
        <div role="group" aria-label={t("files.image.zoom")} className="flex items-center">
          <Button
            variant="toggle"
            size="icon-xs"
            aria-label={t("files.image.zoomOut")}
            title={t("files.image.zoomOutKey")}
            disabled={!loaded || scale <= smallest + 0.001}
            onClick={zoomOut}
          >
            <ZoomOut />
          </Button>
          <output className="w-11 text-center text-2xs text-muted-foreground tabular-nums">
            {loaded ? inPercent(scale) : ""}
          </output>
          <Button
            variant="toggle"
            size="icon-xs"
            aria-label={t("files.image.zoomIn")}
            title={t("files.image.zoomInKey")}
            disabled={!loaded || scale >= largest - 0.001}
            onClick={zoomIn}
          >
            <ZoomIn />
          </Button>
        </div>
        <Button
          variant="toggle"
          size="xs"
          title={t("files.image.fitKey")}
          aria-pressed={zoom === "fit"}
          disabled={!loaded}
          onClick={() => setZoom("fit")}
        >
          {t("files.image.fit")}
        </Button>
        <Button
          variant="toggle"
          size="xs"
          title={t("files.image.actualKey")}
          aria-pressed={zoom === 1}
          disabled={!loaded}
          onClick={() => setZoom(1)}
        >
          {t("files.image.actual")}
        </Button>
      </div>
      <div
        ref={viewport}
        role="group"
        aria-label={path}
        aria-description={t("files.image.keys")}
        aria-busy={!natural && !failed}
        tabIndex={0}
        onKeyDown={onKeyDown}
        className="flex min-h-0 flex-1 overflow-auto p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        {failed ? (
          <p className="m-auto text-row text-muted-foreground">
            {t("files.image.failed", { path })}
          </p>
        ) : (
          <img
            src={src}
            alt={path}
            draggable={false}
            onLoad={(event) => {
              const image = event.currentTarget;
              setNatural({ width: image.naturalWidth, height: image.naturalHeight });
            }}
            onError={() => setFailedSrc(src)}
            style={
              natural ? { width: natural.width * scale, height: natural.height * scale } : undefined
            }
            className={cn(
              "m-auto max-w-none shrink-0",
              !natural && "invisible",
              // Enlarged pixels stay crisp, so a small icon can be checked pixel by pixel.
              scale > 1 && "[image-rendering:pixelated]",
            )}
          />
        )}
      </div>
    </div>
  );
}

/** The element's size, kept current as the tab is resized. */
function useRoom(element: RefObject<HTMLElement | null>): Size | null {
  const [room, setRoom] = useState<Size | null>(null);
  useEffect(() => {
    const target = element.current;
    if (!target) return;
    const measure = () => setRoom({ width: target.clientWidth, height: target.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(target);
    return () => observer.disconnect();
  }, [element]);
  return room;
}
