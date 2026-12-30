// How long ago a Workspace last moved, as a Project's page shows it:
// short ("5m", "2d") beside the title, in words for the tooltip.

import { dateFormat, t } from "@loom/language";
import { useEffect, useState } from "react";
import { commitAge } from "../git/commit-age.ts";

const dayFormat = dateFormat({ day: "numeric", month: "short" });

/** "now", "5m", "3h", "4d", then "12 Mar". */
export function shortAge(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return t("workspaces.age.now");
  if (minutes < 60) return t("workspaces.age.minutes", { number: String(minutes) });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("workspaces.age.hours", { number: String(hours) });
  const days = Math.floor(hours / 24);
  if (days < 7) return t("workspaces.age.days", { number: String(days) });
  return dayFormat(at);
}

/** The same age in words: "5 minutes ago". */
export const longAge = commitAge;

/** The time now, ticking every 30 seconds so ages stay fresh. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
