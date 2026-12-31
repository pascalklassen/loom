// What stands before the number of an ID, in its Property's panel: TASK for TASK-12. The
// numbers themselves are Loom's.

import { longestPrefix, type Property } from "@loom/contract";
import { idInWords, tidyPrefix } from "@loom/databases";
import { t } from "@loom/language";
import { Input } from "@loom/ui/components/input";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { changeProperty } from "./property-changes.ts";

/** Such a number as an example has two figures: it looks like one of many. */
const anExample = 12;

export function IdSetup({ databaseId, property }: { databaseId: string; property: Property }) {
  const queryClient = useQueryClient();
  const example = useId();
  /** What the person typed, until it is kept. */
  const [typed, setTyped] = useState<string | null>(null);
  const now = property.prefix ?? null;
  const next = typed === null ? now : tidyPrefix(typed);
  const keepTyped = () => {
    setTyped(null);
    if (next !== now) void changeProperty(queryClient, databaseId, property, { prefix: next });
  };
  return (
    <div className="flex min-h-row items-center gap-2 px-1">
      <span className="w-18 shrink-0 text-muted-foreground">{t("databases.setup.prefix")}</span>
      <Input
        className="w-28"
        aria-label={t("databases.setup.prefix")}
        aria-describedby={example}
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="done"
        maxLength={longestPrefix}
        placeholder={t("databases.setup.noPrefix")}
        value={typed ?? now ?? ""}
        onChange={({ target }) => setTyped(target.value)}
        onBlur={keepTyped}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          keepTyped();
        }}
      />
      <span id={example} className="min-w-0 truncate text-muted-foreground tabular-nums">
        {idInWords(anExample, { prefix: next ?? undefined })}
      </span>
    </div>
  );
}
