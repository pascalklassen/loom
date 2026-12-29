// Whether this page's live connection to the server holds. The socket
// (client.ts) writes it; the top bar says so when it has been gone for a while.

import { create } from "zustand";

/** Open as long as nothing connects: a page without a subscription, such as a story. */
export const useConnection = create<{ open: boolean }>(() => ({ open: true }));

/**
 * Why a call failed, for the person. `fetch` says no more than that it did, in each
 * browser's own words.
 */
export function whyFailed(error: unknown): string {
  const isCutOff = error instanceof TypeError || !useConnection.getState().open;
  return isCutOff ? "Loom can't be reached" : (error as Error).message;
}

/** Follows a socket that has yet to open, for as long as it lives. */
export function followConnection(socket: EventTarget): void {
  useConnection.setState({ open: false });
  socket.addEventListener("open", () => useConnection.setState({ open: true }));
  socket.addEventListener("close", () => useConnection.setState({ open: false }));
}
