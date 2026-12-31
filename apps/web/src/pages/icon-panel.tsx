// The panel an icon is picked in: emoji or Loom's own icons, a field to search them, the
// colour for one of Loom's own, and the way back to none. The arrows go from the field into
// the grid and through it.

import {
  drawnIcon,
  drawnIconText,
  optionColours,
  type DrawnIcon,
  type OptionColour,
} from "@loom/contract";
import { optionColourName } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@loom/ui/components/input-group";
import { PopoverContent } from "@loom/ui/components/popover";
import { cn } from "@loom/ui/lib/class-names";
import { Circle, Search } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { drawnIcons } from "./drawn-icons.ts";
import { useIconPanel, type IconKind } from "./icon-panel-store.ts";
import { emojiNamed, iconsNamed } from "./icon-words.ts";
import { iconColours } from "./page-icon.tsx";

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
      className="w-82"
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
  const grid = useRef<HTMLDivElement>(null);
  const id = useId();

  const show = (kind: IconKind) => {
    setShows(kind);
    useIconPanel.setState({ shows: kind });
  };
  const recolour = (to: OptionColour | null) => {
    setColour(to);
    useIconPanel.setState({ colour: to });
    if (drawn && drawn.colour !== to) onPick(drawnIconText({ ...drawn, colour: to }), true);
  };
  const found =
    shows === "emoji"
      ? emojiNamed(typed).map(({ sign, words }) => ({ key: sign, words, icon: sign, sign }))
      : iconsNamed(typed).map(({ sign: name, words }) => {
          const Sign = drawnIcons[name];
          const own: DrawnIcon = { name, colour };
          return {
            key: name,
            words,
            icon: drawnIconText(own),
            sign: <Sign aria-hidden className={cn(colour && iconColours[colour])} />,
          };
        });

  return (
    <>
      <div className="flex items-center justify-between gap-1.5">
        <div role="tablist" aria-label={t("pages.icons.kinds")} className="flex gap-0.5">
          {kinds.map((kind) => (
            <Button
              key={kind}
              variant="tab"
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
        <InputGroup>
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
              if (event.key === "Enter" && found[0]) {
                event.preventDefault();
                onPick(found[0].icon);
              } else if (event.key === "ArrowDown") {
                event.preventDefault();
                grid.current?.querySelector("button")?.focus();
              }
            }}
          />
        </InputGroup>
        {shows === "icons" && <Colours picked={colour} onPick={recolour} />}
        {found.length > 0 ? (
          <div
            ref={grid}
            role="group"
            aria-label={t(`pages.icons.${shows}`)}
            className="-m-1 grid max-h-56 scroll-room-1 grid-cols-8 overflow-y-auto py-1 pl-1 touch:grid-cols-6"
            onKeyDown={(event) => moveInGrid(event, () => field.current?.focus())}
          >
            {found.map(({ key, words, icon: its, sign }, index) => (
              <Button
                key={key}
                variant="ghost"
                size="emoji"
                aria-label={words}
                title={shows === "icons" ? words : undefined}
                // One Tab stop; the arrows do the rest.
                tabIndex={index === 0 ? 0 : -1}
                onClick={() => onPick(its)}
              >
                {sign}
              </Button>
            ))}
          </div>
        ) : (
          <p className="px-1 py-3 text-row text-muted-foreground">{t("pages.icons.none")}</p>
        )}
        <span role="status" className="sr-only">
          {typed.trim() !== "" && t("pages.found", { count: found.length })}
        </span>
      </div>
    </>
  );
}

/** The colours for one of Loom's own, the first of them that of the words around it. */
function Colours({
  picked,
  onPick,
}: {
  picked: OptionColour | null;
  onPick: (colour: OptionColour | null) => void;
}) {
  return (
    <div
      role="group"
      aria-label={t("pages.icons.color")}
      className="grid grid-cols-9 justify-items-center touch:grid-cols-5"
    >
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
            onClick={() => onPick(colour)}
          >
            <Circle aria-hidden className={cn("fill-current", colour && iconColours[colour])} />
          </Button>
        );
      })}
    </div>
  );
}

/** Moves the focus with the arrows, as many places up or down as a row holds. */
function moveInGrid(event: KeyboardEvent<HTMLElement>, toField: () => void): void {
  const buttons = [...event.currentTarget.querySelectorAll("button")];
  const at = buttons.indexOf(event.target as HTMLButtonElement);
  const top = buttons[0]?.offsetTop;
  const inARow = buttons.filter(({ offsetTop }) => offsetTop === top).length;
  const steps: Record<string, number> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -inARow,
    ArrowDown: inARow,
  };
  const by = steps[event.key];
  if (by === undefined || at === -1) return;
  event.preventDefault();
  if (at + by < 0 && event.key === "ArrowUp") toField();
  else buttons[at + by]?.focus();
}
