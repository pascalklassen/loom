// The words a condition looks for in a text, typed in its panel. Enter and leaving the
// field keep them. While there are none the condition counts for nothing.

import { maxWordsAsked, type Property } from "@loom/contract";
import { asLine } from "@loom/databases";
import { t } from "@loom/language";
import { Input } from "@loom/ui/components/input";
import { useState } from "react";

export function WordsAsked({
  property,
  value,
  keep,
}: {
  property: Property;
  value: string;
  keep: (words: string) => void;
}) {
  /** What the person typed, until it is kept. */
  const [typed, setTyped] = useState<string | null>(null);
  const keepTyped = () => {
    if (typed !== null && asLine(typed) !== value) keep(asLine(typed));
    setTyped(null);
  };
  return (
    <Input
      variant="small"
      className="w-auto min-w-28 flex-1"
      aria-label={t("databases.lines.words", { property: property.name })}
      placeholder={t("databases.lines.someWords")}
      data-words=""
      enterKeyHint="done"
      autoCapitalize="none"
      maxLength={maxWordsAsked}
      value={typed ?? value}
      onFocus={({ target }) => target.select()}
      onChange={({ target }) => setTyped(target.value)}
      onBlur={keepTyped}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        keepTyped();
      }}
    />
  );
}
