// The panel an icon is picked in: emoji, a field to search them, and the way back
// to none. The arrows go from the field into the emoji and through them.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@loom/ui/components/input-group";
import { PopoverContent } from "@loom/ui/components/popover";
import { Search } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";
import { emojiNamed } from "./emoji.ts";

/** In a `Popover`, which it doesn't close itself. */
export function EmojiPanel({
  onPick,
  onRemove,
  onClosed,
}: {
  onPick: (sign: string) => void;
  /** Left out while there is nothing to remove. */
  onRemove?: (() => void) | undefined;
  /** Takes the focus once it closes. Left out, the button that opened it has it again. */
  onClosed?: () => void;
}) {
  const [typed, setTyped] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const found = emojiNamed(typed);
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
      <div className="flex items-center gap-1.5">
        <InputGroup>
          <InputGroupAddon>
            <Search aria-hidden />
          </InputGroupAddon>
          <InputGroupInput
            ref={field}
            aria-label={t("pages.icons.search")}
            placeholder={t("pages.icons.searchShort")}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Enter" && found[0]) {
                event.preventDefault();
                onPick(found[0].sign);
              } else if (event.key === "ArrowDown") {
                event.preventDefault();
                grid.current?.querySelector("button")?.focus();
              }
            }}
          />
        </InputGroup>
        {onRemove && (
          <Button variant="ghost" onClick={onRemove}>
            {t("common.remove")}
          </Button>
        )}
      </div>
      {found.length > 0 ? (
        <div
          ref={grid}
          role="group"
          aria-label={t("pages.icons.emoji")}
          className="-m-1 grid max-h-56 scroll-room-1 grid-cols-8 overflow-y-auto py-1 pl-1 touch:grid-cols-6"
          onKeyDown={(event) => moveInGrid(event, () => field.current?.focus())}
        >
          {found.map(({ sign, words }, index) => (
            <Button
              key={sign}
              variant="ghost"
              size="emoji"
              aria-label={words}
              // One Tab stop; the arrows do the rest.
              tabIndex={index === 0 ? 0 : -1}
              onClick={() => onPick(sign)}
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
    </PopoverContent>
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
