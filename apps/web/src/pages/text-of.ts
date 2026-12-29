// Which Page a text is of, for what stands in it and asks about that Page.

import { createContext } from "react";

/** Its id. Null for words out of a Page, as a chat shows them. */
export const TextOf = createContext<string | null>(null);
