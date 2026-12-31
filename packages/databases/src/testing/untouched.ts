// What a Page in a test needs besides its name, where when it was made says nothing.

import { momentsIn } from "@loom/language";

export const untouched = { createdAt: 0, updatedAt: 0 };
/** By a clock that is the same wherever the tests run. */
export const momentAt = momentsIn("UTC");
