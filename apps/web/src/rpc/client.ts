// The one client for the Loom contract. Calls go over HTTP (/rpc);
// subscriptions go over the WebSocket (/ws).

import { createORPCClient, DynamicLink } from "@orpc/client";
import { RPCLink as HttpLink } from "@orpc/client/fetch";
import { RPCLink as WebSocketLink } from "@orpc/client/websocket";
import { getEventIteratorSchemaDetails, type ContractRouterClient } from "@orpc/contract";
import { createTanstackQueryUtils } from "@orpc/tanstack-query";
import { contract, type Contract } from "@loom/contract";
import { ReconnectingSocket } from "./reconnecting-socket.ts";

const httpLink = new HttpLink({ url: new URL("/rpc", location.href).href });

// Opened by the first subscription, so a page that never subscribes (a
// fixture, say) never connects.
let webSocketLink: WebSocketLink<object> | undefined;
function subscriptionLink(): WebSocketLink<object> {
  webSocketLink ??= new WebSocketLink({
    websocket: new ReconnectingSocket(
      `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`,
    ),
  });
  return webSocketLink;
}

/** Whether the procedure at `path` streams (its output is an event iterator). */
function isSubscription(path: readonly string[]): boolean {
  let node: unknown = contract;
  for (const key of path) node = (node as Record<string, unknown> | undefined)?.[key];
  const def = (node as { "~orpc"?: { outputSchema?: unknown } } | undefined)?.["~orpc"];
  return getEventIteratorSchemaDetails(def?.outputSchema as never) !== undefined;
}

export const client: ContractRouterClient<Contract> = createORPCClient(
  new DynamicLink((_options, path) => (isSubscription(path) ? subscriptionLink() : httpLink)),
);

/** Query and mutation options for TanStack Query. */
export const orpc = createTanstackQueryUtils(client);
