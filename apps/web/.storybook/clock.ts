// The time of day, for stories that say it: Home greets the person by it, and
// a reference picture must not depend on when it was taken.

import { spyOn } from "storybook/test";

/** A `beforeEach` that makes it nine in the morning, whatever the clock says. */
export function inTheMorning(): () => void {
  const hours = spyOn(Date.prototype, "getHours").mockReturnValue(9);
  return () => hours.mockRestore();
}
