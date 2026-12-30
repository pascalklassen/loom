// "Ask Claude" in the top bar: opens a chat beside what shows, and closes it.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Sparkles } from "lucide-react";
import { useFocusBack } from "../use-focus-back.ts";

/** A short bar has room for its icon only. */
export function AskClaudeToggle({
  shown,
  ask,
  close,
}: {
  /** Whether the chat shows. */
  shown: boolean;
  ask: () => void;
  close: () => void;
}) {
  const button = useFocusBack<HTMLButtonElement>(shown);
  return (
    <Button
      ref={button}
      variant="choice"
      size="sm"
      aria-label={t("pages.ask.claude")}
      title={t("pages.ask.claude")}
      aria-pressed={shown}
      onClick={shown ? close : ask}
    >
      <Sparkles />
      <span className="hidden @2xl/bar:inline">{t("pages.ask.claude")}</span>
    </Button>
  );
}
