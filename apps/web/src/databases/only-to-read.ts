// Whether a View is only read, as in an old Version of a Page: its rows lead to their
// pages, and nothing about them, their values or the View can be changed there.

import { createContext, use } from "react";

export const OnlyToRead = createContext(false);

/** Whether a View stays as it is set up while its rows can change, as in the text of a locked Page. */
export const SetupStays = createContext(false);

/** Whether nothing about how a View is set up can be changed there, whatever holds for its rows. */
export const useSetupStays = (): boolean => [use(OnlyToRead), use(SetupStays)].some(Boolean);
