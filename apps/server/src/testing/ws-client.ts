// Test helper: a Loom client over its own WebSocket, signed in with the
// server's cookie, as a browser tab or the desktop window has. Pass another
// cookie to connect as a Device.

import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/websocket";
import type { ContractRouterClient } from "@orpc/contract";
import { WebSocket } from "ws";
import type { Contract } from "@loom/contract";
import type { SpawnedServer } from "./spawn-server.ts";

export interface WsClient {
  client: ContractRouterClient<Contract>;
  socket: WebSocket;
  close(): void;
}

export async function connectClient(
  server: Pick<SpawnedServer, "port" | "origin" | "cookie">,
  options: { cookie?: string } = {},
): Promise<WsClient> {
  const socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`, {
    headers: { origin: server.origin, cookie: options.cookie ?? server.cookie },
  });
  socket.binaryType = "arraybuffer";
  await new Promise((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  const client: ContractRouterClient<Contract> = createORPCClient(
    new RPCLink({ websocket: socket }),
  );
  return { client, socket, close: () => socket.close() };
}
