// The name of the place, as the window's own: on the taskbar, a browser's tab and its
// history, where several windows would all be called "Loom".

import { useEffect } from "react";
import { step, useSteps } from "./trail.ts";

export function useWindowTitle(): void {
  const place = useSteps().at(-1);
  const title = !place || place.key === step.home ? "Loom" : `${place.title} – Loom`;
  useEffect(() => {
    document.title = title;
  }, [title]);
}
