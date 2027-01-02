// The server's front: guards, then routes for oRPC over HTTP (/rpc) and
// WebSocket (/ws), sign-in, and the web build. Listens on 127.0.0.1 only. The
// same whether Loom has its database or only its backups; what it answers is
// the router's.

import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { AddressInfo, Socket } from "node:net";
import { hostname } from "node:os";
import { join } from "node:path";
import { createAdaptorServer, upgradeWebSocket } from "@hono/node-server";
import type { Router } from "@orpc/server";
import { RPCHandler as FetchRpcHandler } from "@orpc/server/fetch";
import { RPCHandler as WsRpcHandler } from "@orpc/server/ws";
import { Hono } from "hono";
import { WebSocketServer, type WebSocket } from "ws";
import { z } from "zod";
import { blockFrameHeaders, blockFramePage, blockFrameRoute } from "@loom/blocks";
import { embedFrameHeaders, embedFramePage, embedFrameRoute } from "@loom/pages";
import { t } from "@loom/language";
import { writeFileAtomic } from "./atomic-file.ts";
import type { Credentials } from "./credentials.ts";
import { deviceNameFrom } from "./devices/device-name.ts";
import type { Devices } from "./devices/devices.ts";
import { guards, type GuardEnv } from "./guards.ts";
import { forThePerson } from "./settings/for-the-person.ts";
import type { Caller, Copied, RpcContext } from "./router.ts";
import {
  installFiles,
  loginPage,
  loginScript,
  relaunchScript,
  securityHeaders,
  serveWeb,
} from "./web.ts";
import type { Reader } from "./databases/database-table.ts";

const publicRoutes = new Set([
  "GET /login",
  "HEAD /login",
  "GET /login.js",
  "GET /relaunch.js",
  "GET /auth/status",
  "POST /auth/exchange",
  // The installable app's own files: a browser fetches the manifest without
  // cookies.
  ...installFiles.map((path) => `GET ${path}`),
]);

export interface FrontOptions {
  /** 0 picks a free port. */
  port: number;
  dataDir: string;
  webRoot: string;
  extraOrigins: readonly string[];
  publicOrigins: readonly string[];
  credentials: Credentials;
  devices: Devices;
  // oxlint-disable-next-line typescript/no-explicit-any
  router: Router<any, RpcContext>;
  /** Knows how the person has things written. */
  db: Reader;
  /** Routes besides the RPC's, behind the same guards. */
  routes?: (app: Hono<GuardEnv>) => void;
  /** A client's WebSocket closed. */
  onClientGone?: (clientId: string) => void;
}

export interface Front {
  readonly port: number;
  close(): Promise<void>;
}

/** An answer on its way when the server closes gets this long to arrive. */
const answersMs = 1_000;

export async function openFront(options: FrontOptions): Promise<Front> {
  const { credentials, devices, publicOrigins } = options;
  const handlersOf = (router: FrontOptions["router"]) => ({
    http: new FetchRpcHandler(router),
    ws: new WsRpcHandler(router),
  });
  const own = handlersOf(options.router);
  const ofCopies = new WeakMap<Copied, typeof own>();
  const rpcFor = ({ forPictures }: Caller): typeof own => {
    if (!forPictures?.copy) return own;
    const handlers = ofCopies.get(forPictures.copy) ?? handlersOf(forPictures.copy.router);
    ofCopies.set(forPictures.copy, handlers);
    return handlers;
  };
  let port = 0;

  const app = new Hono<GuardEnv>();
  app.use(securityHeaders);
  app.use(
    guards({
      port: () => port,
      extraOrigins: options.extraOrigins,
      publicOrigins,
      credentials,
      db: options.db,
      isPublic: (method, path) => publicRoutes.has(`${method} ${path}`),
    }),
  );

  app.get("/login", (c) => c.html(forThePerson(options.db, loginPage)));
  app.get("/login.js", (c) =>
    c.body(loginScript, 200, { "Content-Type": "text/javascript; charset=utf-8" }),
  );
  app.get("/relaunch.js", (c) =>
    c.body(relaunchScript, 200, { "Content-Type": "text/javascript; charset=utf-8" }),
  );
  // The sign-in page asks this first: a browser already signed in keeps its
  // Device and leaves the code unspent.
  app.get("/auth/status", (c) =>
    c.json({
      server: forThePerson(options.db, () => t("server.signIn.serverOn", { computer: hostname() })),
      signedIn: c.get("caller") !== null,
    }),
  );
  app.post("/auth/exchange", async (c) => {
    const body = z.object({ code: z.string() }).safeParse(await c.req.json().catch(() => null));
    if (!body.success || !credentials.redeemLoginCode(body.data.code)) {
      return c.text("Invalid or expired code", 401);
    }
    const replaced = c.get("caller")?.deviceId;
    const { token } = devices.create(
      forThePerson(options.db, () => deviceNameFrom(c.req.header("user-agent"))),
    );
    if (replaced !== undefined) devices.revoke(replaced);
    // Through a public origin the page is on HTTPS, so the cookie can say Secure.
    const secure = publicOrigins.includes(c.req.header("origin") ?? "");
    c.header("Set-Cookie", credentials.deviceCookie(port, token, { secure }));
    return c.body(null, 204);
  });

  // What a custom block runs in. It holds nothing of the person's: Loom hands it the code.
  app.get(blockFrameRoute, (c) => c.body(blockFramePage, 200, { ...blockFrameHeaders }));

  // What a website in a Page is shown in: it takes the address from Loom's own page alone.
  app.get(embedFrameRoute, (c) => c.body(embedFramePage, 200, { ...embedFrameHeaders }));

  options.routes?.(app);

  app.all("/rpc/*", async (c) => {
    const context: RpcContext = { caller: c.get("caller")!, db: options.db };
    const { matched, response } = await rpcFor(context.caller).http.handle(c.req.raw, {
      prefix: "/rpc",
      context,
    });
    return matched ? response : c.notFound();
  });

  // A revoked or expired Device loses its open sockets at once.
  const deviceSockets = new Map<string, Set<WebSocket>>();
  devices.onRemoved((id) => {
    for (const socket of deviceSockets.get(id) ?? []) socket.terminate();
    deviceSockets.delete(id);
  });

  app.get(
    "/ws",
    upgradeWebSocket((c) => {
      const caller = c.get("caller")!;
      // One client per socket: what it reports lasts as long as the socket.
      const client = { id: randomUUID() };
      const context: RpcContext = { caller, client, db: options.db };
      return {
        onClose: () => options.onClientGone?.(client.id),
        onOpen: (_event, ws) => {
          const socket = ws.raw as WebSocket;
          const id = caller.deviceId;
          if (id !== undefined) {
            const sockets = deviceSockets.get(id) ?? new Set<WebSocket>();
            deviceSockets.set(id, sockets.add(socket));
            socket.once("close", () => sockets.delete(socket));
          }
          void rpcFor(caller).ws.upgrade(socket, { context });
        },
      };
    }),
  );

  app.use(serveWeb(options.webRoot));

  const wss = new WebSocketServer({ noServer: true });
  const server = createAdaptorServer({ fetch: app.fetch, websocket: { server: wss } });
  const connections = new Set<Socket>();
  server.on("connection", (socket: Socket) => {
    connections.add(socket);
    socket.once("close", () => connections.delete(socket));
  });
  const listen = (wanted: number) =>
    new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(wanted, "127.0.0.1", () => {
        server.off("error", reject);
        resolve();
      });
    });
  if (options.port === 0) {
    // Any free port, but the same one as last time when it is still free:
    // tailscale serve and the Devices' cookies name it.
    const last = await readLastPort(options.dataDir);
    const reused =
      last !== null &&
      (await listen(last).then(
        () => true,
        (error: NodeJS.ErrnoException) => {
          if (error.code !== "EADDRINUSE" && error.code !== "EACCES") throw error;
          return false;
        },
      ));
    if (!reused) await listen(0);
  } else {
    await listen(options.port);
  }
  port = (server.address() as AddressInfo).port;
  if (options.port === 0) await recordLastPort(options.dataDir, port);
  return {
    port,
    close: async () => {
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((resolve) => {
        // One that was just becoming a WebSocket is neither among `wss.clients`
        // yet nor among those `closeAllConnections` knows, and would hold this up.
        const enough = setTimeout(() => {
          for (const socket of connections) socket.destroy();
        }, answersMs);
        server.close(() => {
          clearTimeout(enough);
          resolve();
        });
      });
    },
  };
}

/** The data folder's record of the port a `--port 0` server last listened on. */
const lastPortFile = "port";

async function readLastPort(dataDir: string): Promise<number | null> {
  const text = await readFile(join(dataDir, lastPortFile), "utf8").catch(() => null);
  const port = Number(text?.trim());
  return Number.isInteger(port) && port > 0 && port <= 65_535 ? port : null;
}

async function recordLastPort(dataDir: string, port: number): Promise<void> {
  if ((await readLastPort(dataDir)) === port) return;
  await writeFileAtomic(
    join(dataDir, lastPortFile),
    `${port}
`,
  );
}
