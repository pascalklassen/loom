// The panel an icon is picked in: emoji or Loom's own icons, a field to search them, one at
// random, the colour for one of Loom's own, and the way back to none. The arrows go from the
// field into the grid and through it (icon-grid.tsx).

import { drawnIcon, drawnIconText, optionColours, type OptionColour } from "@loom/contract";
import { optionColourName } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@loom/ui/components/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@loom/ui/components/popover";
import { cn } from "@loom/ui/lib/class-names";
import { Circle, Search, Shuffle } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import { IconGrid, type IconGridHandle } from "./icon-grid.tsx";
import { useIconPanel, type IconKind } from "./icon-panel-store.ts";
import { emojiSections, named } from "./icon-words.ts";
import { useIconList } from "./icons-loaded.ts";
import { DrawnIcon, iconColours } from "./page-icon.tsx";

const kinds: readonly IconKind[] = ["emoji", "icons"];

/** In a `Popover`, which it doesn't close itself. */
export function IconPanel({
  icon,
  onPick,
  onRemove,
  onClosed,
}: {
  /** The one there is. */
  icon: string | null;
  /** `goesOn`: only its colour is another, and the person may still look for one. */
  onPick: (icon: string, goesOn?: boolean) => void;
  /** Left out while there is nothing to remove. */
  onRemove?: (() => void) | undefined;
  /** Takes the focus once it closes. Left out, the button that opened it has it again. */
  onClosed?: () => void;
}) {
  return (
    <PopoverContent
      aria-label={t("pages.icons.pick")}
      className="w-102"
      onCloseAutoFocus={(event) => {
        if (!onClosed) return;
        event.preventDefault();
        onClosed();
      }}
    >
      <InPanel icon={icon} onPick={onPick} onRemove={onRemove} />
    </PopoverContent>
  );
}

/** There only while it is open, so that it opens each time on what the icon is by then. */
function InPanel({
  icon,
  onPick,
  onRemove,
}: Pick<Parameters<typeof IconPanel>[0], "icon" | "onPick" | "onRemove">) {
  const drawn = icon === null ? null : drawnIcon(icon);
  const last = useIconPanel();
  const [shows, setShows] = useState<IconKind>(
    icon === null ? last.shows : drawn ? "icons" : "emoji",
  );
  const [colour, setColour] = useState(drawn ? drawn.colour : last.colour);
  const [typed, setTyped] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const grid = useRef<IconGridHandle>(null);
  const id = useId();
  const ownSections = useIconList()?.iconSections();
  const sections = shows === "emoji" ? emojiSections() : ownSections;
  const found = useMemo(
    () => (sections && typed.trim() !== "" ? named(sections, typed) : null),
    [sections, typed],
  );

  const show = (kind: IconKind) => {
    setShows(kind);
    useIconPanel.setState({ shows: kind });
  };
  const recolour = (to: OptionColour | null) => {
    setColour(to);
    useIconPanel.setState({ colour: to });
    if (drawn && drawn.colour !== to) onPick(drawnIconText({ ...drawn, colour: to }), true);
  };
  const textOf = (sign: string) =>
    shows === "emoji" ? sign : drawnIconText({ name: sign, colour });
  const pickAny = () => {
    const among = found ?? sections?.flatMap(({ listed }) => listed) ?? [];
    const any = among[Math.floor(Math.random() * among.length)];
    if (any) onPick(textOf(any.sign), true);
  };

  return (
    <>
      <div className="flex items-center justify-between gap-1.5">
        <div role="tablist" aria-label={t("pages.icons.kinds")} className="flex gap-0.5">
          {kinds.map((kind) => (
            <Button
              key={kind}
              variant="pill"
              size="sm"
              role="tab"
              id={`${id}-${kind}`}
              aria-selected={shows === kind}
              aria-controls={`${id}-panel`}
              onClick={() => {
                show(kind);
                field.current?.focus();
              }}
            >
              {t(`pages.icons.${kind}`)}
            </Button>
          ))}
        </div>
        {onRemove && (
          <Button variant="ghost" size="sm" onClick={onRemove}>
            {t("common.remove")}
          </Button>
        )}
      </div>
      <div
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-${shows}`}
        className="flex min-h-0 flex-col gap-2"
      >
        <div className="flex items-center gap-1">
          <InputGroup className="min-w-0 flex-1">
            <InputGroupAddon>
              <Search aria-hidden />
            </InputGroupAddon>
            <InputGroupInput
              ref={field}
              // The panel opens on the search, not on what stands over it.
              autoFocus
              aria-label={t("pages.icons.search")}
              placeholder={t("pages.icons.searchShort")}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Enter" && found?.[0]) {
                  event.preventDefault();
                  onPick(textOf(found[0].sign));
                } else if (event.key === "ArrowDown") {
                  event.preventDefault();
                  grid.current?.focus();
                }
              }}
            />
          </InputGroup>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("pages.icons.random")}
            title={t("pages.icons.random")}
            onClick={pickAny}
          >
            <Shuffle aria-hidden />
          </Button>
          {shows === "icons" && <ColourButton picked={colour} onPick={recolour} />}
        </div>
        <IconGrid
          key={shows}
          ref={grid}
          label={t(`pages.icons.${shows}`)}
          sections={sections ?? []}
          found={found}
          none={t("pages.icons.none")}
          onPick={(sign) => onPick(textOf(sign))}
          onSection={() => setTyped("")}
          onLeave={() => field.current?.focus()}
        >
          {shows === "emoji"
            ? (sign) => sign
            : (sign) => <DrawnIcon name={sign} className={cn(colour && iconColours[colour])} />}
        </IconGrid>
        <span role="status" className="sr-only">
          {found && t("pages.found", { count: found.length })}
        </span>
      </div>
    </>
  );
}

/** The colour the icons have, a press away from the others; the first is that of the words around it. */
function ColourButton({
  picked,
  onPick,
}: {
  picked: OptionColour | null;
  onPick: (colour: OptionColour | null) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("pages.icons.color")}
          title={t("pages.icons.color")}
        >
          <Circle aria-hidden className={cn("fill-current", picked && iconColours[picked])} />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label={t("pages.icons.color")}>
        <div className="flex gap-0.5 touch:grid touch:grid-cols-5">
          {[null, ...optionColours].map((colour) => {
            const name = colour ? optionColourName(colour) : t("databases.setup.noColor");
            return (
              <Button
                key={colour ?? "none"}
                variant="choice"
                size="icon-sm"
                aria-label={name}
                title={name}
                aria-pressed={picked === colour}
                onClick={() => {
                  onPick(colour);
                  setOpen(false);
                }}
              >
                <Circle aria-hidden className={cn("fill-current", colour && iconColours[colour])} />
              </Button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
