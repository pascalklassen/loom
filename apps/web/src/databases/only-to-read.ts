// Whether a View is only read, as in an old Version of a Page: its rows lead to their
// pages, and nothing about them, their values or the View can be changed there.

import { createContext } from "react";

export const OnlyToRead = createContext(false);
