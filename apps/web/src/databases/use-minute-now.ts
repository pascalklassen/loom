// Which day and minute it is by this device's clock, kept up as time goes by.

import type { Day } from "@loom/contract";
import { useEffect, useState } from "react";

const lookEveryMs = 30_000;

const two = (part: number) => String(part).padStart(2, "0");
function read(): { day: Day; minute: number } {
  const now = new Date(Date.now());
  return {
    day: `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`,
    minute: now.getHours() * 60 + now.getMinutes(),
  };
}

export function useMinuteNow(): { day: Day; minute: number } {
  const [now, setNow] = useState(read);
  useEffect(() => {
    const timer = setInterval(
      () => setNow((was) => (read().minute === was.minute ? was : read())),
      lookEveryMs,
    );
    return () => clearInterval(timer);
  }, []);
  return now;
}
