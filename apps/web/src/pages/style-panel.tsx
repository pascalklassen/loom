// "Style" in a Page's "…": its main colour and how much of it lies in the page, its font,
// and whether columns and Views stand in cards. Each counts at once and is one change in the
// Page's history. The rest of a look is Claude's to set
// (docs/adr/0017-a-page-style-is-values-not-css.md).

import {
  plainParts,
  styleFont,
  styleSize,
  styleTint,
  wordedParts,
  type Page,
  type PageLetters,
  type StylePart,
} from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Input } from "@loom/ui/components/input";
import { Panel } from "@loom/ui/components/panel";
import { Switch } from "@loom/ui/components/switch";
import { useQueryClient } from "@tanstack/react-query";
import { Ban, Pipette } from "lucide-react";
import { useEffect, useEffectEvent, useRef } from "react";
import { Choices } from "./choices.tsx";
import { setLook } from "./page-changes.ts";

/** `name` is that of its text, `pages.look.colors`. */
const colours = [
  { name: "graphite", is: "#5d6167" },
  { name: "blue", is: "#3d7ea6" },
  { name: "teal", is: "#2f7f79" },
  { name: "green", is: "#4f7f4f" },
  { name: "amber", is: "#b07d2b" },
  { name: "clay", is: "#a8573f" },
  { name: "rose", is: "#a8507a" },
  { name: "violet", is: "#6d5aa8" },
] as const;

export function StylePanel({
  open,
  anchor,
  page,
  onClose,
}: {
  open: boolean;
  anchor: HTMLElement | null;
  page: Page;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { colour, letters = plainParts.letters, cards } = page.style ?? {};
  const set = (...changes: StylePart[]) => void setLook(queryClient, page, changes);
  const setColour = (main: string) =>
    set({ part: "colour", to: { main, tint: colour?.tint ?? "soft" } });
  const setLetters = (to: PageLetters) => {
    const isPlain = to.font === "theme" && to.size === "normal";
    set({ part: "letters", to: isPlain ? null : to });
  };
  const own = colours.every(({ is }) => is !== colour?.main) ? colour?.main : undefined;
  const parts = wordedParts.filter((part) => page.style?.[part]);
  return (
    <Panel open={open} anchor={anchor} title={t("pages.look.name")} onClose={onClose}>
      <div
        role="group"
        aria-label={t("pages.look.color")}
        className="-mx-1 grid grid-cols-5 gap-0.5"
      >
        <Swatch
          name={t("pages.look.ofTheme")}
          picked={!colour}
          onPick={() => colour && set({ part: "colour", to: null })}
        >
          <span className="flex size-full items-center justify-center rounded-md border border-input text-muted-foreground">
            <Ban aria-hidden className="size-4" />
          </span>
        </Swatch>
        {colours.map(({ name, is }) => (
          <Swatch
            key={name}
            name={t(`pages.look.colors.${name}`)}
            picked={is === colour?.main}
            onPick={() => setColour(is)}
          >
            <span className="size-full rounded-md" style={{ backgroundColor: is }} />
          </Swatch>
        ))}
        <OwnColour is={own} from={colour?.main ?? colours[1].is} onPick={setColour} />
      </div>
      {colour && (
        <Choices
          name={t("pages.look.tint")}
          of={styleTint.options.map((is) => ({ is, name: t(`pages.look.tints.${is}`) }))}
          picked={colour.tint}
          onPick={(tint) => set({ part: "colour", to: { ...colour, tint } })}
        />
      )}
      <Choices
        name={t("pages.look.font")}
        of={styleFont.options.map((is) => ({ is, name: t(`pages.look.fonts.${is}`) }))}
        picked={letters.font}
        onPick={(font) => setLetters({ ...letters, font })}
      />
      <Choices
        name={t("pages.look.size")}
        of={styleSize.options.map((is) => ({ is, name: t(`pages.look.sizes.${is}`) }))}
        picked={letters.size}
        onPick={(size) => setLetters({ ...letters, size })}
      />
      <Switch
        className="ml-1"
        checked={cards !== undefined}
        onCheckedChange={(on) =>
          set({
            part: "cards",
            to: on ? { ...plainParts.cards, on: [...plainParts.cards.on] } : null,
          })
        }
      >
        {t("pages.look.cards")}
      </Switch>
      <p className="pl-1 text-xs text-muted-foreground">{t("pages.look.more")}</p>
      {parts.length > 0 && (
        <Button
          variant="ghost"
          className="-ml-1.5 justify-start"
          onClick={() => set(...parts.map((part) => ({ part, to: null })))}
        >
          {t("pages.look.remove")}
        </Button>
      )}
    </Panel>
  );
}

function Swatch({
  name,
  picked,
  onPick,
  children,
}: {
  name: string;
  picked: boolean;
  onPick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      variant="choice"
      size="swatch"
      aria-label={name}
      title={name}
      aria-pressed={picked}
      onClick={onPick}
    >
      {children}
    </Button>
  );
}

/** Any other colour, from the browser's or the phone's own picker. */
function OwnColour({
  is,
  from,
  onPick,
}: {
  is: string | undefined;
  /** What the picker starts at. */
  from: string;
  onPick: (colour: string) => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const pick = useEffectEvent(onPick);
  useEffect(() => {
    const input = field.current!;
    // React's own `onChange` tells of every colour on the way, each a change in the history.
    const picked = () => pick(input.value);
    input.addEventListener("change", picked);
    return () => input.removeEventListener("change", picked);
  }, []);
  return (
    <>
      <Swatch
        name={t("pages.look.another")}
        picked={is !== undefined}
        onPick={() => {
          field.current!.value = from;
          field.current!.showPicker();
        }}
      >
        <span
          className="flex size-full items-center justify-center rounded-md border border-input bg-popover text-popover-foreground"
          style={is ? { backgroundColor: is } : undefined}
        >
          {!is && <Pipette aria-hidden className="size-4" />}
        </span>
      </Swatch>
      <Input ref={field} type="color" variant="unseen" tabIndex={-1} aria-hidden data-own-color />
    </>
  );
}
