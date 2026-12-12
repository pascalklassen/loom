// The bar every design review flips variants with (the design-variants skill):
// bottom centre, ← and → to cycle, and a light/dark flip. Only stories mount
// it; the app never imports anything from this folder.

import { Button } from "@loom/ui/components/button";
import { applyDocumentTheme, useDocumentTheme } from "@loom/ui/lib/document-theme";
import { ChevronLeft, ChevronRight, Moon, Sun } from "lucide-react";
import { Fragment, useEffect, useState, type ReactNode } from "react";

export interface Variant {
  /** Short and stable: `a`, `b`, `c`. */
  key: string;
  /** What sets it apart, in a few words: "Sidebar list". */
  name: string;
  render: () => ReactNode;
}

/** One variant at a time, with the switcher over it. Switching remounts the variant. */
export function Variants({
  variants,
  initial,
}: {
  variants: readonly Variant[];
  /** The key shown first; the first variant when left out. */
  initial?: string;
}) {
  const [current, setCurrent] = useState(initial);
  const variant = variants.find((candidate) => candidate.key === current) ?? variants[0];
  if (!variant) return null;
  return (
    <>
      <Fragment key={variant.key}>{variant.render()}</Fragment>
      <VariantSwitcher variants={variants} current={variant.key} onChange={setCurrent} />
    </>
  );
}

/** Where ← and → belong to the control under focus, not to the switcher. */
const ownsArrowKeys =
  "input, textarea, select, [contenteditable=''], [contenteditable='true'], .monaco-editor, " +
  "[role='menu'], [role='menubar'], [role='listbox'], [role='tablist'], [role='radiogroup'], " +
  "[role='slider'], [role='tree']";

export function VariantSwitcher({
  variants,
  current,
  onChange,
}: {
  variants: readonly Pick<Variant, "key" | "name">[];
  current: string;
  onChange: (key: string) => void;
}) {
  const index = Math.max(
    0,
    variants.findIndex((variant) => variant.key === current),
  );
  const go = (by: -1 | 1) =>
    onChange(variants[(index + by + variants.length) % variants.length]!.key);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.shiftKey) return;
      if (event.target instanceof Element && event.target.closest(ownsArrowKeys)) return;
      event.preventDefault();
      go(event.key === "ArrowLeft" ? -1 : 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const theme = useDocumentTheme();
  const variant = variants[index];
  if (!variant) return null;
  return (
    <div
      role="toolbar"
      aria-label="Design variants"
      className="fixed bottom-6 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-1 rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg"
    >
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Previous variant"
        aria-keyshortcuts="ArrowLeft"
        onClick={() => go(-1)}
      >
        <ChevronLeft />
      </Button>
      <p aria-live="polite" className="flex min-w-0 items-baseline gap-2 px-1 text-row">
        <span className="font-semibold">{variant.key.toUpperCase()}</span>
        <span className="truncate">{variant.name}</span>
        <span className="text-2xs whitespace-nowrap text-muted-foreground tabular-nums">
          {index + 1} of {variants.length}
        </span>
      </p>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Next variant"
        aria-keyshortcuts="ArrowRight"
        onClick={() => go(1)}
      >
        <ChevronRight />
      </Button>
      <div role="separator" aria-orientation="vertical" className="mx-0.5 h-5 w-px bg-border" />
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={theme === "dark" ? "Light theme" : "Dark theme"}
        onClick={() => applyDocumentTheme(theme === "dark" ? "light" : "dark")}
      >
        {theme === "dark" ? <Sun /> : <Moon />}
      </Button>
    </div>
  );
}
