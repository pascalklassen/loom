// Stories have no server, so the live connection some pages open (a
// Workspace's file events, say) could only fail, and a story that runs past
// three seconds would then say "Connection lost". Here it waits for good:
// it neither opens nor closes, and whether it holds is a story's to set
// (`useConnection`). Other sockets, such as Vite's, are left alone.

import { onSocketOpen } from "../src/rpc/client.ts";

class WaitingSocket extends EventTarget {
  readonly readyState = WebSocket.CONNECTING;
  binaryType = "arraybuffer";
  send(): void {}
  close(): void {}
}

globalThis.WebSocket = new Proxy(WebSocket, {
  construct: (target, args: ConstructorParameters<typeof WebSocket>) =>
    new URL(args[0], location.href).pathname === "/ws"
      ? new WaitingSocket()
      : Reflect.construct(target, args),
});

/**
 * Makes the connection once, before any story, rather than in the middle of the
 * first one that needs it: until it opens it counts as lost.
 */
export function connectToNothing(): void {
  onSocketOpen(() => {});
}
