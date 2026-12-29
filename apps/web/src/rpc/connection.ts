// Whether this page's live connection to the server holds. The socket
// (client.ts) writes it; the top bar says so when it has been gone for a while.

import { create } from "zustand";

/** Open as long as nothing connects: a page without a subscription, such as a story. */
export const useConnection = create<{ open: boolean }>(() => ({ open: true }));

/** Whether a call failed because the server wasn't there. */
export const isCutOff = (error: unknown): boolean =>
  error instanceof TypeError || !useConnection.getState().open;

/** Follows a socket that has yet to open, for as long as it lives. */
export function followConnection(socket: EventTarget): void {
  useConnection.setState({ open: false });
  socket.addEventListener("open", () => useConnection.setState({ open: true }));
  socket.addEventListener("close", () => useConnection.setState({ open: false }));
}
