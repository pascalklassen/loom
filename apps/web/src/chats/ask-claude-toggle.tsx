// "Ask Claude" in the top bar: opens a chat beside what shows, and closes it.

import { Button } from "@loom/ui/components/button";
import { Sparkles } from "lucide-react";
import { useEffect, useRef } from "react";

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
  const button = useRef<HTMLButtonElement>(null);
  // The chat that closes takes the focus with it: it comes back to where it opened.
  const showed = useRef(shown);
  useEffect(() => {
    if (showed.current && !shown && document.activeElement === document.body) {
      button.current?.focus();
    }
    showed.current = shown;
  }, [shown]);
  return (
    <Button
      ref={button}
      variant="choice"
      size="sm"
      aria-label="Ask Claude"
      title="Ask Claude"
      aria-pressed={shown}
      onClick={shown ? close : ask}
    >
      <Sparkles />
      <span className="hidden @2xl/bar:inline">Ask Claude</span>
    </Button>
  );
}
