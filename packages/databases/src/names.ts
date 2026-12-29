// Whether a name in a Database is taken. When two are the same is said in one place for all
// that is named (`sameName` of @loom/formula).

import { oneCalled } from "@loom/formula";

/**
 * The one that has this name already, and none for `own`, the one that is renamed, while it
 * stays called as it is: another may have that name too, from before they counted as the same.
 */
export function takenBy<Named extends { id: string; name: string }>(
  name: string,
  all: readonly Named[],
  own?: string,
): Named | undefined {
  if (all.some((each) => each.id === own && each.name.trim() === name.trim())) return undefined;
  return oneCalled(
    all.filter(({ id }) => id !== own),
    name,
  );
}
