// The panel a cover is picked in: a photo from Pexels, a picture of the person's own or one of a few gradients,
// and for one that is there how high it stands, which part shows, and the way back to none.
// It stays open, so that the person can try a few.

import { coverHeight, type PageCover, type Photo } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Panel } from "@loom/ui/components/panel";
import { ImageUp } from "lucide-react";
import { useRef, useState } from "react";
import { PhotoSearch } from "../photos/photo-search.tsx";
import { Choices } from "./choices.tsx";
import { coverGradients, gradientImage, isSameGradient } from "./cover-gradients.ts";

/** The parts of a picture that are picked without a mouse; anything between them is dragged. */
const parts = [
  { at: 0, name: "pages.cover.top" },
  { at: 50, name: "pages.cover.middle" },
  { at: 100, name: "pages.cover.bottom" },
] as const;

export function CoverPanel({
  open,
  anchor,
  cover,
  onPick,
  onPicture,
  onPhoto,
  onClose,
}: {
  open: boolean;
  anchor: HTMLElement | null;
  cover: PageCover | undefined;
  /** Null takes it away. */
  onPick: (cover: PageCover | null) => void;
  /** A file of this device to make it of. */
  onPicture: (file: File) => void;
  /** One that was found, to make it of; settles once that is done. */
  onPhoto: (photo: Photo) => Promise<void>;
  onClose: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const height = cover?.height ?? "medium";
  /** What photos are looked for, whose results take the place of the other pictures. */
  const [words, setWords] = useState<string | null>(null);
  return (
    <Panel open={open} anchor={anchor} title={t("pages.cover.name")} onClose={onClose}>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        data-cover-file
        onChange={(event) => {
          const [file] = event.target.files ?? [];
          // The same file can be picked again.
          event.target.value = "";
          if (file) onPicture(file);
        }}
      />
      <PhotoSearch words={words} onLook={setWords} onPick={onPhoto} />
      {words === null && (
        <>
          <Button variant="outline" onClick={() => input.current?.click()}>
            <ImageUp data-icon="inline-start" />
            {t("pages.cover.ownPicture")}
          </Button>
          <div
            role="group"
            aria-label={t("pages.cover.gradient")}
            className="-mx-1 grid grid-cols-5 gap-0.5"
          >
            {coverGradients.map(({ name, of }) => (
              <Button
                key={name}
                variant="choice"
                size="swatch"
                aria-label={t(`pages.cover.gradients.${name}`)}
                title={t(`pages.cover.gradients.${name}`)}
                aria-pressed={isSameGradient(of, cover?.of)}
                onClick={() => onPick({ of, height, at: 50 })}
              >
                <span
                  className="size-full rounded-md"
                  style={{ backgroundImage: gradientImage(of) }}
                />
              </Button>
            ))}
          </div>
        </>
      )}
      {cover && (
        <>
          <Choices
            name={t("pages.cover.height")}
            of={coverHeight.options.map((is) => ({ is, name: t(`pages.cover.heights.${is}`) }))}
            picked={cover.height}
            onPick={(to) => onPick({ ...cover, height: to })}
          />
          {cover.of.type === "picture" && (
            <Choices
              name={t("pages.cover.shows")}
              of={parts.map(({ at, name }) => ({ is: at, name: t(name) }))}
              picked={cover.at}
              onPick={(at) => onPick({ ...cover, at })}
            />
          )}
          <Button variant="ghost" className="-ml-1.5 justify-start" onClick={() => onPick(null)}>
            {t("pages.cover.remove")}
          </Button>
        </>
      )}
    </Panel>
  );
}
