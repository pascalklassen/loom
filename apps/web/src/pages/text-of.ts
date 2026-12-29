// Which Page a text is, for a View in it: only there it shows its rows. What Claude changed,
// as a chat shows it, belongs to a Page too (`PageOfTextContext` in linked.ts), but isn't one.

import { createContext } from "react";

/** Its id. Null for words out of a Page, as a chat shows them. */
export const TextOf = createContext<string | null>(null);
