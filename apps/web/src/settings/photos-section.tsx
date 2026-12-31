// Settings → Photos: the person's own free key for Pexels. The server keeps it and never
// gives it back, so all that shows of one is that it is there.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Input } from "@loom/ui/components/input";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { use, useState } from "react";
import { Around } from "../around.tsx";
import { hasKeyQueryKey, PhotoServerContext, useHasPhotoKey } from "../photos/photo-server.ts";
import { troubleWords } from "../photos/photo-search.tsx";
import { Section } from "./section.tsx";

export function PhotosSection() {
  const server = use(PhotoServerContext);
  const queryClient = useQueryClient();
  const hasKey = useHasPhotoKey();
  const [typed, setTyped] = useState("");
  const [wrong, setWrong] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const set = async (key: string | null) => {
    setIsBusy(true);
    setWrong(null);
    try {
      const trouble = await server.setKey(key);
      if (trouble) {
        setWrong(troubleWords(trouble));
        return;
      }
      setTyped("");
      queryClient.setQueryData(hasKeyQueryKey, key !== null);
    } catch {
      setWrong(t("photos.notSaved"));
    } finally {
      setIsBusy(false);
    }
  };
  if (hasKey === undefined) return null;
  return (
    <Section id="photos" title={t("settings.photos.title")} note={t("settings.photos.note")}>
      {hasKey ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="flex items-center gap-2 text-row">
            <Check aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            {t("settings.photos.kept")}
          </p>
          <Button size="sm" variant="outline" disabled={isBusy} onClick={() => void set(null)}>
            {t("settings.photos.remove")}
          </Button>
        </div>
      ) : (
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (typed.trim() !== "" && !isBusy) void set(typed.trim());
          }}
        >
          <Input
            type="password"
            // It is no password of this site, so a browser shouldn't offer one or keep it.
            autoComplete="off"
            data-1p-ignore
            aria-label={t("settings.photos.key")}
            placeholder={t("settings.photos.key")}
            aria-invalid={wrong !== null || undefined}
            aria-describedby="photos-key-note"
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              setWrong(null);
            }}
          />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={typed.trim() === "" || isBusy}
          >
            {isBusy ? t("settings.photos.checking") : t("common.save")}
          </Button>
        </form>
      )}
      <p
        id="photos-key-note"
        role={wrong ? "alert" : undefined}
        className={cn("text-2xs", wrong ? "text-destructive" : "text-muted-foreground")}
      >
        {wrong ??
          (hasKey ? (
            t("settings.photos.where")
          ) : (
            <Around text={(site) => t("settings.photos.about", { site })}>
              <a
                href="https://www.pexels.com/api/"
                target="_blank"
                rel="noreferrer"
                className="text-link underline underline-offset-4"
              >
                {t("settings.photos.site")}
              </a>
            </Around>
          ))}
      </p>
    </Section>
  );
}
