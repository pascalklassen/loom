import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { useLayoutEffect, useRef, type ComponentProps } from "react";

/**
 * "Show 4 more" right under a list that shows its first ones. Once all of them show the
 * button is gone, and the first one it showed takes the focus, so that the keyboard goes
 * on from there. It stays mounted for that, with nothing to draw.
 */
export function ShowMore({
  more,
  atOnce = more,
  onShow,
  firstOfThem,
  label = "",
  size = "sm",
  inLine = false,
  className,
}: {
  /** How many don't show. */
  more: number;
  /** How many a press shows; all of them unless said. */
  atOnce?: number;
  onShow: () => void;
  /** Finds the first one a press showed, where the list isn't right before the button. */
  firstOfThem?: () => HTMLElement | null | undefined;
  /** What there is more of, for a screen reader, where several stand side by side. */
  label?: string;
  /** Its words start where those of the rows do. */
  inLine?: boolean;
} & Pick<ComponentProps<typeof Button>, "size" | "className">) {
  const pressed = useRef<(() => HTMLElement | null | undefined) | null>(null);
  useLayoutEffect(() => {
    const find = pressed.current;
    pressed.current = null;
    if (more <= 0) find?.()?.focus({ preventScroll: true });
  });
  if (more <= 0) return null;
  return (
    <Button
      variant="ghost"
      size={size}
      className={cn("self-start", inLine && "-ml-2.5 touch:-ml-3.5", className)}
      onClick={({ currentTarget }) => {
        const list = currentTarget.previousElementSibling;
        const shown = list?.children.length ?? 0;
        pressed.current = firstOfThem ?? (() => inRow(list?.children[shown]));
        onShow();
      }}
    >
      {t("common.showMore", { count: Math.min(atOnce, more) })}
      {label && <span className="sr-only"> {label}</span>}
    </Button>
  );
}

/** What is pressed in a row, or the row itself where nothing is. */
const inRow = (row: Element | undefined): HTMLElement | null =>
  row?.querySelector<HTMLElement>("a[href], button") ?? (row as HTMLElement | undefined) ?? null;
