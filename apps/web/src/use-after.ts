// Feedback timing (docs/STYLEGUIDE.md): what a wait shows depends on how long
// it has gone on. A control disables at once; a spinner comes after about
// 200 ms, and words saying what is happening after about 3 s.

import { useEffect, useState } from "react";

/** When a spinner comes in, and when stage words do. */
export const spinnerAfterMs = 200;
export const stageWordsAfterMs = 3000;

/** True once `active` has held for `ms`; false again as soon as it ends. */
export function useAfter(active: boolean, ms: number): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!active) {
      setLate(false);
      return;
    }
    const timer = setTimeout(() => setLate(true), ms);
    return () => clearTimeout(timer);
  }, [active, ms]);
  return active && late;
}
