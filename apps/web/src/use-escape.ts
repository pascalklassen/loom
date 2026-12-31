// Esc while something is under way that it ends, such as a drag: whatever else it would do
// waits for the next press.

import { useEffect, useEffectEvent } from "react";

export function useEscape(isUnderWay: boolean, end: () => void): void {
  const onEnd = useEffectEvent(end);
  useEffect(() => {
    if (!isUnderWay) return;
    const press = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onEnd();
    };
    window.addEventListener("keydown", press, { capture: true });
    return () => window.removeEventListener("keydown", press, { capture: true });
  }, [isUnderWay]);
}
