// The one client for the Loom contract. Calls go over HTTP (/rpc);
// subscriptions go over the WebSocket (/ws).

import { createORPCClient, DynamicLink } from "@orpc/client";
import { RPCLink as HttpLink } from "@orpc/client/fetch";
import { RPCLink as WebSocketLink } from "@orpc/client/websocket";
import { getEventIteratorSchemaDetails, type ContractRouterClient } from "@orpc/contract";
import { createTanstackQueryUtils } from "@orpc/tanstack-query";
import { contract, type Contract } from "@loom/contract";
import { followConnection } from "./connection.ts";
import { ReconnectingSocket } from "./reconnecting-socket.ts";
import { noticeSilence } from "./silence.ts";

const httpLink = new HttpLink({ url: new URL("/rpc", location.href).href });

// Opened by the first subscription, so a page that never subscribes (a
// story, say) never connects.
let webSocketLink: WebSocketLink<object> | undefined;
let socketTarget: ReconnectingSocket | undefined;
function subscriptionLink(): WebSocketLink<object> {
  if (!webSocketLink) {
    socketTarget = new ReconnectingSocket(
      `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`,
    );
    followConnection(socketTarget);
    const link = new WebSocketLink({ websocket: socketTarget });
    webSocketLink = link;
    noticeSilence(socketTarget, () => {
      // The answer itself says nothing new, nor does having none.
      link.call(["system", "health"], undefined, { context: {} }).catch(() => {});
    });
  }
  return webSocketLink;
}

/** Calls `listener` each time the WebSocket opens, the first time included. */
export function onSocketOpen(listener: () => void): () => void {
  subscriptionLink();
  const socket = socketTarget!;
  socket.addEventListener("open", listener);
  return () => socket.removeEventListener("open", listener);
}

/** Procedures whose effect lasts as long as the connection they came over. */
const overSocket = new Set(["presence.report"]);

/** Whether the procedure at `path` streams (its output is an event iterator). */
function isSubscription(path: readonly string[]): boolean {
  let node: unknown = contract;
  for (const key of path) node = (node as Record<string, unknown> | undefined)?.[key];
  const def = (node as { "~orpc"?: { outputSchema?: unknown } } | undefined)?.["~orpc"];
  return getEventIteratorSchemaDetails(def?.outputSchema as never) !== undefined;
}

export const client: ContractRouterClient<Contract> = createORPCClient(
  new DynamicLink((_options, path) =>
    isSubscription(path) || overSocket.has(path.join(".")) ? subscriptionLink() : httpLink,
  ),
);

/** Query and mutation options for TanStack Query. */
export const orpc = createTanstackQueryUtils(client);
