// Notices a connection that is gone though nobody closed it: the Wi-Fi dropped, or the
// computer slept. The browser would go on for minutes, as a page can't see its pings.
// So after a while without a word the server is asked for one, over the same socket,
// and without any the socket is given up, for a new one to take its place.
//
// Whatever the server says counts, so nothing is asked while it talks. An answer clears
// the wait however late the timers of a hidden tab come, so such a tab stays connected.

import type { ReconnectingSocket } from "./reconnecting-socket.ts";

/** Quiet for this long, the server is asked. */
const quietMs = 15_000;
/** How long it has to say something then. */
const answerMs = 10_000;
/** At most this, for an answer that waits behind a long message on a slow connection. */
const longestAnswerMs = 80_000;

/** Gives up `socket` once it is silent. `ask` has the server say something over it. */
export function noticeSilence(socket: ReconnectingSocket, ask: () => void): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isAsked = false;
  let patience = answerMs;
  const listen = () => {
    clearTimeout(timer);
    isAsked = false;
    timer = setTimeout(() => {
      isAsked = true;
      timer = setTimeout(() => {
        patience = Math.min(patience * 2, longestAnswerMs);
        socket.drop();
      }, patience);
      ask();
    }, quietMs);
  };
  socket.addEventListener("open", listen);
  socket.addEventListener("message", () => {
    if (isAsked) patience = answerMs;
    listen();
  });
  socket.addEventListener("close", () => clearTimeout(timer));
  window.addEventListener("offline", () => socket.drop());
  window.addEventListener("online", () => socket.tryNow());
}
