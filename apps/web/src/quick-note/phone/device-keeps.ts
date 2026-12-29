// Whether what waits on this phone is safe there: said before the person relies on it.

import { create } from "zustand";
import { keepsNotes } from "../waiting/kept-notes.ts";

export const useDeviceKeeps = create<{
  /** False: a private window, storage turned off, or no room. Null until it is known. */
  keeps: boolean | null;
  /** The browser may remove what is kept when the phone runs out of room. */
  mayBeRemoved: boolean;
}>()(() => ({ keeps: null, mayBeRemoved: false }));

/** Looks as the page opens. */
export async function lookWhetherItKeeps(): Promise<void> {
  const keeps = await keepsNotes();
  const isPromised = (await navigator.storage?.persisted?.()) ?? false;
  useDeviceKeeps.setState({ keeps, mayBeRemoved: !isPromised });
}

/** Has the browser promise not to remove them. Firefox asks the person, so only once there is one to keep. */
export async function askForAPromise(): Promise<void> {
  if (!useDeviceKeeps.getState().mayBeRemoved) return;
  const isPromised = await navigator.storage?.persist?.().catch(() => false);
  useDeviceKeeps.setState({ mayBeRemoved: !isPromised });
}
