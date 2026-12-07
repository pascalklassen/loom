// Resume by sequence, end to end: the real server, oRPC over a WebSocket, and
// the client loop from @loom/contract. The socket is dropped mid-stream.

import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/websocket";
import type { ContractRouterClient } from "@orpc/contract";
import { afterAll, beforeAll, expect, test } from "vitest";
import { WebSocket } from "ws";
import { followLive, type Contract, type Tick, type TicksSnapshot } from "@loom/contract";
import { spawnServer, type SpawnedServer } from "./testing/spawn-server.ts";

let server: SpawnedServer;
beforeAll(async () => {
  server = await spawnServer();
});
afterAll(async () => {
  await server?.stop();
});

/** A fresh WebSocket and oRPC client, as the browser has after a reconnect. */
async function connect() {
  const socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`, {
    headers: { origin: server.origin, cookie: server.cookie },
  });
  socket.binaryType = "arraybuffer";
  await new Promise((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  const client: ContractRouterClient<Contract> = createORPCClient(
    new RPCLink({ websocket: socket }),
  );
  return { socket, client };
}

test("a dropped socket resumes from the last seq and sees every tick exactly once", async () => {
  const seen: { kind: "snapshot" | "delta"; seq: number; count: number }[] = [];
  const tokens: (string | undefined)[] = [];
  const done = new AbortController();
  const sockets: WebSocket[] = [];
  let dropped = false;

  const following = followLive<TicksSnapshot, Tick>(
    async function* (resumeFrom, signal) {
      tokens.push(resumeFrom);
      const { socket, client } = await connect();
      sockets.push(socket);
      yield* await client.system.ticks({ rate: 20 }, { lastEventId: resumeFrom, signal });
    },
    {
      snapshot: (data, seq) => seen.push({ kind: "snapshot", seq, count: data.count }),
      delta: (tick, seq) => {
        seen.push({ kind: "delta", seq, count: tick.count });
        const deltas = seen.filter((event) => event.kind === "delta").length;
        if (deltas === 5 && !dropped) {
          // Drop the connection with no close handshake, as a crash or a
          // network loss would, and stay away while ticks keep coming.
          dropped = true;
          sockets.at(-1)?.terminate();
        }
        if (deltas === 30) done.abort();
      },
    },
    { signal: done.signal, retryDelay: () => 300 },
  );
  await following;
  for (const socket of sockets) socket.close();

  expect(dropped).toBe(true);
  expect(tokens).toHaveLength(2);
  expect(tokens[0]).toBeUndefined();
  expect(tokens[1]).toMatch(/:\d+$/);

  // One snapshot, then a gap-free run of deltas: the reconnect replayed what
  // the 300 ms away missed instead of starting over.
  const [first, ...deltas] = seen;
  expect(first?.kind).toBe("snapshot");
  expect(deltas.every((event) => event.kind === "delta")).toBe(true);
  expect(deltas.map((event) => event.seq)).toEqual(
    deltas.map((_, index) => (first?.seq ?? 0) + 1 + index),
  );
  expect(deltas.map((event) => event.count)).toEqual(
    deltas.map((_, index) => (first?.count ?? 0) + 1 + index),
  );
});

test("a resume token from another stream instance gets a fresh snapshot", async () => {
  const { socket, client } = await connect();
  const events = await client.system.ticks({ rate: 20 }, { lastEventId: "not-this-stream:12" });
  const first = await events.next();
  socket.close();
  expect(first.value).toMatchObject({ type: "snapshot" });
});
