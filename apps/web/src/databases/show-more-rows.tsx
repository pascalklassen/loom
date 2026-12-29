// "Show 50 more" under the rows of a View, or under the cards of a board's column. How
// many show is kept for as long as the app is open (shown-rows.ts).

import { ShowMore } from "../shell/show-more.tsx";
import { titleOf } from "./new-row.tsx";
import { useShownRows } from "./shown-rows.ts";

/** How many of them show. */
export const useMost = (of: string, atOnce: number): number =>
  useShownRows((state) => state.most[of]) ?? atOnce;

export function ShowMoreRows({
  of,
  hidden,
  atOnce,
  ...button
}: {
  /** Whose number it is that shows (`useShownRows`). */
  of: string;
  /** The ids of those that don't show, in order. */
  hidden: readonly string[];
  /** How many show at first, and how many more each time. */
  atOnce: number;
  label?: string;
  inLine?: boolean;
}) {
  const most = useMost(of, atOnce);
  return (
    <ShowMore
      {...button}
      className="mt-1.5"
      more={hidden.length}
      atOnce={atOnce}
      onShow={() => useShownRows.getState().show(of, most + atOnce)}
      firstOfThem={() => titleOf(hidden[0]!)}
    />
  );
}
