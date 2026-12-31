// Looks for a photo on Pexels, in the panel of a Page's cover. Every search counts against
// the person's key, so it goes out with Enter and not with every letter. Without a key it
// says where one goes.

import { maxPhotoWords, type Photo, type PhotoTrouble } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@loom/ui/components/input-group";
import { cn } from "@loom/ui/lib/class-names";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { LoaderCircle, Search, X } from "lucide-react";
import { use, useRef, useState } from "react";
import { photosLink } from "../shell/links.ts";
import { PhotoServerContext, useHasPhotoKey } from "./photo-server.ts";

export const troubleWords = (trouble: PhotoTrouble): string => t(`photos.trouble.${trouble}`);

export function PhotoSearch({
  words,
  onLook,
  onPick,
}: {
  /** What is looked for; null while nothing is. */
  words: string | null;
  onLook: (words: string | null) => void;
  /** Settles once the photo is taken, or can't be. */
  onPick: (photo: Photo) => Promise<void>;
}) {
  const hasKey = useHasPhotoKey();
  const field = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState(words ?? "");
  if (hasKey === undefined) return null;
  if (!hasKey) {
    return (
      <p className="px-1 text-xs text-muted-foreground">
        {t("photos.needsKey")}{" "}
        <Link
          {...photosLink}
          className="rounded-sm text-link underline underline-offset-4 outline-none touch:py-3 focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t("photos.toSettings")}
        </Link>
      </p>
    );
  }
  return (
    <>
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          onLook(typed.trim() || null);
        }}
      >
        <InputGroup>
          <InputGroupAddon>
            <Search aria-hidden />
          </InputGroupAddon>
          <InputGroupInput
            ref={field}
            // Its own Clear stands at the end.
            type="text"
            enterKeyHint="search"
            maxLength={maxPhotoWords}
            aria-label={t("photos.search")}
            placeholder={t("photos.search")}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
          {(typed !== "" || words !== null) && (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-xs"
                aria-label={t("photos.clear")}
                onClick={() => {
                  setTyped("");
                  onLook(null);
                  field.current?.focus();
                }}
              >
                <X />
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>
      </form>
      {words !== null && <Found key={words} words={words} onPick={onPick} />}
    </>
  );
}

function Found({ words, onPick }: { words: string; onPick: (photo: Photo) => Promise<void> }) {
  const server = use(PhotoServerContext);
  const [taking, setTaking] = useState<number | null>(null);
  const { data, error, isFetching, fetchNextPage, refetch } = useInfiniteQuery({
    queryKey: ["photos", words],
    queryFn: ({ pageParam, signal }) => server.search(words, pageParam, signal),
    initialPageParam: 1,
    getNextPageParam: (last, all) => ("more" in last && last.more ? all.length + 1 : null),
    // The same words ask only once an hour.
    staleTime: (query) =>
      query.state.data?.pages.some((page) => "trouble" in page) ? 0 : 60 * 60_000,
    retry: false,
  });
  const pages = data?.pages ?? [];
  // Pexels may count on between two pages, and give one of the first again.
  const photos = [
    ...new Map(
      pages.flatMap((page) => ("photos" in page ? page.photos : [])).map((each) => [each.id, each]),
    ).values(),
  ];
  const last = pages.at(-1);
  const trouble = last && "trouble" in last ? last.trouble : error ? "not-reached" : null;
  const more = last && "more" in last && last.more;
  const pick = async (photo: Photo) => {
    setTaking(photo.id);
    try {
      await onPick(photo);
    } finally {
      setTaking(null);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      {photos.length > 0 && (
        <ul
          aria-label={t("photos.found")}
          className="-mx-1 grid max-h-72 scroll-room-1 grid-cols-2 gap-0.5 overflow-y-auto"
        >
          {photos.map((photo) => (
            <li key={photo.id}>
              <Button
                variant="choice"
                size="photo"
                aria-label={
                  photo.shows
                    ? t("photos.of", { shows: photo.shows, name: photo.by.name })
                    : t("photos.by", { name: photo.by.name })
                }
                title={t("photos.by", { name: photo.by.name })}
                aria-busy={taking === photo.id}
                disabled={taking !== null && taking !== photo.id}
                onClick={() => {
                  if (taking === null) void pick(photo);
                }}
              >
                <span
                  className="relative block size-full overflow-hidden rounded-md"
                  style={{ backgroundColor: photo.colour ?? undefined }}
                >
                  <img
                    src={server.url(photo.id)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    className="size-full object-cover"
                  />
                  {taking === photo.id && (
                    <span className="absolute inset-0 grid place-items-center bg-background/70 text-foreground">
                      <LoaderCircle aria-hidden className="size-5 animate-spin" />
                    </span>
                  )}
                </span>
              </Button>
            </li>
          ))}
        </ul>
      )}
      <p
        role="status"
        className={cn("px-1 text-xs text-muted-foreground", trouble && "text-destructive")}
      >
        {isFetching
          ? t("photos.searching")
          : trouble
            ? troubleWords(trouble)
            : photos.length === 0
              ? t("photos.none")
              : ""}
      </p>
      <div className="flex items-center justify-between gap-2">
        {/* Pexels asks for the way to it wherever its photos are looked for. */}
        <a
          href="https://www.pexels.com"
          target="_blank"
          rel="noreferrer"
          className="flex items-center rounded-sm px-1 text-xs text-muted-foreground underline underline-offset-4 outline-none touch:min-h-11 focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t("photos.from")}
        </a>
        {!isFetching && trouble && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void (photos.length > 0 ? fetchNextPage() : refetch())}
          >
            {t("common.tryAgain")}
          </Button>
        )}
        {!isFetching && more && (
          <Button variant="ghost" size="sm" onClick={() => void fetchNextPage()}>
            {t("photos.more")}
          </Button>
        )}
      </div>
    </div>
  );
}
