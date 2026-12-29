import { useEffect, useState } from "react";

/** Whether this has gone on for more than a second, as long as a Page's own line waits (page.css). */
export function useTakesLong(goesOn: boolean): boolean {
  const [isLong, setIsLong] = useState(false);
  useEffect(() => {
    if (!goesOn) return;
    const timer = setTimeout(() => setIsLong(true), 1000);
    return () => {
      clearTimeout(timer);
      setIsLong(false);
    };
  }, [goesOn]);
  return goesOn && isLong;
}
