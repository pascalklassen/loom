// The field for a name in a panel: a Property's, a View's, or one of the values a Choice
// can have. Why a name can't be taken stands under it at once.

import { t } from "@loom/language";
import { Input } from "@loom/ui/components/input";
import { cn } from "@loom/ui/lib/class-names";
import { useId, useState, type ComponentProps } from "react";

export function NameField({
  name,
  label = t("projects.name"),
  listed = false,
  whole = false,
  onName,
  trouble,
  ...field
}: {
  name: string;
  label?: string;
  /** It stands in a list of them, and is lighter. */
  listed?: boolean;
  /** Typing replaces what is in it: a name nobody gave. */
  whole?: boolean;
  onName: (name: string) => void;
  trouble: string | null;
  "data-focus"?: string;
} & Pick<ComponentProps<typeof Input>, "autoFocus" | "placeholder" | "onBlur" | "onKeyDown">) {
  const why = useId();
  return (
    <div className={cn("flex min-w-0 flex-col", listed ? "flex-1" : "gap-1")}>
      <Input
        variant={listed ? "listed" : "default"}
        aria-label={label}
        placeholder={t("projects.name")}
        aria-invalid={trouble !== null || undefined}
        aria-describedby={trouble === null ? undefined : why}
        enterKeyHint={listed ? "done" : undefined}
        value={name}
        onFocus={(event) => whole && event.target.select()}
        onChange={(event) => onName(event.target.value)}
        {...field}
      />
      {trouble !== null && (
        <p id={why} role="alert" className={cn("text-xs text-destructive", listed && "px-2 py-1")}>
          {trouble}
        </p>
      )}
    </div>
  );
}

/**
 * Another name for what has one. Enter and leaving the field keep it; what can't be a
 * name leaves the one it has. A field that was only open keeps nothing, nor does one
 * typed back to what it showed: someone else may have renamed it since.
 */
export function OtherName({
  name,
  troubleWith,
  keep,
  close,
  autoFocus = true,
  ...field
}: {
  name: string;
  troubleWith: (name: string) => string | null;
  keep: (name: string) => void;
  /** What Enter shuts, if it does. */
  close?: () => void;
} & Pick<
  ComponentProps<typeof NameField>,
  "autoFocus" | "data-focus" | "label" | "listed" | "whole"
>) {
  /** What the person typed, and the name it was typed over. */
  const [typed, setTyped] = useState<{ words: string; over: string } | null>(null);
  const trouble = typed && troubleWith(typed.words);
  const keepTyped = () => {
    setTyped(null);
    const words = typed?.words.trim();
    if (!trouble && words && words !== typed?.over && words !== name) keep(words);
  };
  return (
    <NameField
      {...field}
      autoFocus={autoFocus}
      name={typed?.words ?? name}
      onName={(words) => setTyped((was) => ({ words, over: was?.over ?? name }))}
      trouble={trouble}
      onBlur={keepTyped}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing || trouble) return;
        event.preventDefault();
        keepTyped();
        close?.();
      }}
    />
  );
}
