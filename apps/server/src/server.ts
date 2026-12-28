// Assembles the Loom server: guards, then routes for oRPC over HTTP (/rpc) and
// WebSocket (/ws), sign-in, and the web build. Listens on 127.0.0.1 only.

import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve as absolute } from "node:path";
import type { AddressInfo } from "node:net";
import { hostname } from "node:os";
import { createAdaptorServer, upgradeWebSocket } from "@hono/node-server";
import { RPCHandler as FetchRpcHandler } from "@orpc/server/fetch";
import { RPCHandler as WsRpcHandler } from "@orpc/server/ws";
import { Hono } from "hono";
import { WebSocketServer, type WebSocket } from "ws";
import { z } from "zod";
import {
  imageRoute,
  midTurn,
  publicOriginProblem,
  serverFileName,
  workspaceStateFacts,
  type ProjectWithRepository,
} from "@loom/contract";
import { writeFileAtomic } from "./atomic-file.ts";
import { backupFilePatterns } from "./backups/backup-files.ts";
import { backupsDir } from "./backups/backup-store.ts";
import { Backups, backUpBeforeUpdate } from "./backups/backups.ts";
import { systemClock, type Clock } from "./clock.ts";
import { Credentials } from "./credentials.ts";
import { databaseFile, openStores } from "./db/stores.ts";
import { deviceNameFrom } from "./devices/device-name.ts";
import { Devices } from "./devices/devices.ts";
import { Notifier } from "./notifications/notifier.ts";
import { Presence } from "./notifications/presence.ts";
import { loadVapidKeys } from "./notifications/vapid.ts";
import { acceptableEndpoint, sendPush } from "./notifications/web-push.ts";
import { guards, type GuardEnv } from "./guards.ts";
import type { OffLimits } from "./agents/agent.ts";
import { createAgentAdapter, type AgentChoice } from "./agents/agent-choice.ts";
import { Pages } from "./pages/pages.ts";
import { Projects } from "./projects/projects.ts";
import { Sessions } from "./sessions/sessions.ts";
import { SettingsStore } from "./settings/settings.ts";
import { CheckoutFiles } from "./files/checkout-files.ts";
import { serveImage } from "./files/image-route.ts";
import { Uploads } from "./files/uploads.ts";
import { Layouts } from "./layouts/layouts.ts";
import { Doctor } from "./doctor/doctor.ts";
import { CreateFromSearch } from "./workspaces/create-from-search.ts";
import { Workspaces } from "./workspaces/workspaces.ts";
import { createRouter, type RpcContext } from "./router.ts";
import { claimServerFile, type ServerFileClaim } from "./server-file.ts";
import type { PathSource } from "./login-shell.ts";
import { Ticker } from "./ticker.ts";
import { branchPrefix, ghLoginOnce } from "./worktrees/branch-prefix.ts";
import { defaultWorktreeRoot, Worktrees } from "./worktrees/worktrees.ts";
import {
  installFiles,
  loginPage,
  loginScript,
  relaunchScript,
  securityHeaders,
  serveWeb,
} from "./web.ts";

export interface LoomServerOptions {
  /** 0 picks a free port. */
  port: number;
  /** Holds loom.db and cache.db; created when missing. */
  dataDir: string;
  /** The web build to serve. */
  webRoot: string;
  /** Origins accepted besides the server's own, such as a Vite dev server. Dev builds only. */
  extraOrigins?: readonly string[];
  /** The agent Sessions run. Default: Claude Code. */
  agent?: AgentChoice;
  /** Where Worktrees go unless the person set a root. Default: `<home>/loom/worktrees`. */
  worktreeRoot?: string;
  /**
   * `https:` origins of Tailscale Serve or a proxy in front of the listener,
   * from `--public-origin`. Joined with the stored setting at start.
   */
  publicOrigins?: readonly string[];
  /** Where children's PATH came from, for the Doctor (login-shell.ts). */
  pathSource?: PathSource;
  /** The time everything stored goes by. Default: the system's. */
  clock?: Clock;
}

export interface LoomServer {
  readonly port: number;
  readonly credentials: Credentials;
  /** The public origins in force since start: the flag's, then the setting's. */
  readonly publicOrigins: readonly string[];
  /** Where sign-in links point: the first public origin, else the server's own. */
  linkOrigin(): string;
  /**
   * Why a restart now would cut work off (an agent working or waiting on the
   * person, a workspace being set up, landed or closed), or null.
   */
  busy(): string | null;
  close(): Promise<void>;
}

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

/** How often to look for Devices not seen for 30 days. */
const pruneIntervalMs = 60 * 60 * 1000;

/**
 * Starts the server on its data folder. Throws DataDirInUseError while
 * another live server holds that folder (see server-file.ts), and
 * UpdateStoppedError when the database can't be backed up before a migration.
 */
export async function startLoomServer(options: LoomServerOptions): Promise<LoomServer> {
  for (const origin of options.publicOrigins ?? []) {
    const problem = publicOriginProblem(origin);
    if (problem) throw new Error(`Bad public origin ${origin}: ${problem}`);
  }
  mkdirSync(options.dataDir, { recursive: true });
  const claim = await claimServerFile(options.dataDir);
  try {
    return await startClaimed(options, claim);
  } catch (error) {
    await claim.release();
    throw error;
  }
}

async function startClaimed(
  options: LoomServerOptions,
  claim: ServerFileClaim,
): Promise<LoomServer> {
  const startedAt = performance.now();
  const clock = options.clock ?? systemClock;
  const now = () => clock.now();
  await backUpBeforeUpdate(options.dataDir, clock);
  const stores = openStores(options.dataDir);
  if (stores.db.readOnly) {
    console.error(`[server] ${stores.db.path} is from a newer Loom; opened read-only.`);
  }
  const backups = await Backups.open(stores.db, options.dataDir, clock);
  const devices = new Devices(stores.db, { now });
  devices.prune();
  const stopPruning = clock.every(pruneIntervalMs, () => void devices.prune());
  const credentials = new Credentials({ devices, now });
  const presence = new Presence();
  const ticker = new Ticker();
  const projects = new Projects(stores.db);
  const settings = new SettingsStore(stores.db);
  // A change to the setting applies at the next start, like the listener's port.
  const publicOrigins = [
    ...new Set([...(options.publicOrigins ?? []), ...settings.read().publicOrigins]),
  ];
  const linkOrigin = () =>
    publicOrigins[0] ?? options.extraOrigins?.[0] ?? `http://127.0.0.1:${port}`;
  const worktreeRoot = () =>
    settings.read().worktreeRoot ?? options.worktreeRoot ?? defaultWorktreeRoot();
  const ghLogin = ghLoginOnce();
  const prefixFor = (project: ProjectWithRepository) =>
    branchPrefix(project.path, settings.read().branchPrefix, ghLogin);
  const worktrees = new Worktrees({
    db: stores.db,
    projects,
    root: worktreeRoot,
    branchPrefix: prefixFor,
    now,
  });
  const doctor = new Doctor({
    worktreeRoot,
    projects: () => projects.list(),
    defenderExcludedRoot: () => settings.read().defenderExcludedRoot,
    recordDefenderExclusion: (root) => settings.update({ defenderExcludedRoot: root }),
    port: () => port,
    publicOrigins,
    storedPublicOrigins: () => settings.read().publicOrigins,
    ...(options.pathSource ? { pathSource: options.pathSource } : {}),
  });
  const agent = createAgentAdapter(options.agent ?? "claude", () =>
    ownFiles(options.dataDir, backups.folder),
  );
  const sessions = new Sessions({ db: stores.db, projects, adapter: agent, now });
  const workspaces = new Workspaces({ db: stores.db, projects, sessions, worktrees, agent, now });
  const sources = new CreateFromSearch({
    projects,
    branchPrefix: prefixFor,
    workspacesNotEnded: () =>
      workspaces.list().filter((workspace) => !workspaceStateFacts[workspace.state].ended),
  });
  const layouts = new Layouts({
    db: stores.db,
    hasWorkspace: (id) => !!workspaces.get(id),
    hasProject: (id) => !!projects.get(id),
    now,
  });
  const pages = new Pages({
    db: stores.db,
    hasProject: (id) => !!projects.get(id),
    workspace: (id) => workspaces.get(id),
    now,
  });
  const files = new CheckoutFiles({ projects, workspaces });
  const uploads = new Uploads(options.dataDir);
  const vapidKeys = await loadVapidKeys(options.dataDir);
  const notifier = new Notifier({
    sessions,
    projects,
    presence,
    devices,
    send: (subscription, payload) => {
      if (!acceptableEndpoint(subscription.endpoint)) return Promise.resolve(400);
      return sendPush(subscription, payload, {
        keys: vapidKeys,
        // Push services want a contact; this names none, by choice.
        subject: "mailto:loom@localhost",
        ttlSeconds: 300,
        urgency: "high",
      });
    },
  });
  if (!stores.db.readOnly) {
    void workspaces
      .recover()
      .catch((error: unknown) => console.error("[workspaces] recover:", error));
  }
  const router = createRouter({
    ticker,
    projects,
    sessions,
    settings,
    workspaces,
    sources,
    layouts,
    pages,
    files,
    uploads,
    doctor,
    backups,
    devices,
    presence,
    notifier,
    vapidPublicKey: vapidKeys.publicKey,
    credentials,
    linkOrigin,
    startedAt,
  });
  const httpRpc = new FetchRpcHandler(router);
  const wsRpc = new WsRpcHandler(router);
  let port = 0;

  const app = new Hono<GuardEnv>();
  app.use(securityHeaders);
  app.use(
    guards({
      port: () => port,
      extraOrigins: options.extraOrigins ?? [],
      publicOrigins,
      credentials,
      isPublic: (method, path) => publicRoutes.has(`${method} ${path}`),
    }),
  );

  app.get("/login", (c) => c.html(loginPage));
  app.get("/login.js", (c) =>
    c.body(loginScript, 200, { "Content-Type": "text/javascript; charset=utf-8" }),
  );
  app.get("/relaunch.js", (c) =>
    c.body(relaunchScript, 200, { "Content-Type": "text/javascript; charset=utf-8" }),
  );
  // The sign-in page asks this first: a browser already signed in keeps its
  // Device and leaves the code unspent.
  app.get("/auth/status", (c) =>
    c.json({ server: `Loom on ${hostname()}`, signedIn: c.get("caller") !== null }),
  );
  app.post("/auth/exchange", async (c) => {
    const body = z.object({ code: z.string() }).safeParse(await c.req.json().catch(() => null));
    if (!body.success || !credentials.redeemLoginCode(body.data.code)) {
      return c.text("Invalid or expired code", 401);
    }
    const replaced = c.get("caller")?.deviceId;
    const { token } = devices.create(deviceNameFrom(c.req.header("user-agent")));
    if (replaced !== undefined) devices.revoke(replaced);
    // Through a public origin the page is on HTTPS, so the cookie can say Secure.
    const secure = publicOrigins.includes(c.req.header("origin") ?? "");
    c.header("Set-Cookie", credentials.deviceCookie(port, token, { secure }));
    return c.body(null, 204);
  });

  // An image tab's bytes, same-origin.
  app.get(imageRoute, serveImage(files));

  app.all("/rpc/*", async (c) => {
    const context: RpcContext = { caller: c.get("caller")! };
    const { matched, response } = await httpRpc.handle(c.req.raw, { prefix: "/rpc", context });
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
      // One client per socket: its presence report lasts as long as the socket.
      const client = { id: randomUUID() };
      const context: RpcContext = { caller, client };
      return {
        onClose: () => presence.disconnect(client.id),
        onOpen: (_event, ws) => {
          const socket = ws.raw as WebSocket;
          const id = caller.deviceId;
          if (id !== undefined) {
            const sockets = deviceSockets.get(id) ?? new Set<WebSocket>();
            deviceSockets.set(id, sockets.add(socket));
            socket.once("close", () => sockets.delete(socket));
          }
          void wsRpc.upgrade(socket, { context });
        },
      };
    }),
  );

  app.use(serveWeb(options.webRoot));

  const wss = new WebSocketServer({ noServer: true });
  const server = createAdaptorServer({ fetch: app.fetch, websocket: { server: wss } });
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
  await claim.publish(port, credentials.secret);
  backups.start();

  return {
    port,
    credentials,
    publicOrigins,
    linkOrigin,
    busy: () => {
      const working = sessions.list().filter((session) => midTurn(session.state));
      if (working.length > 0) {
        return working.length === 1
          ? `An agent is working on “${working[0]!.title}”.`
          : `${working.length} agents are working.`;
      }
      const workspace = workspaces
        .list()
        .find((candidate) => workspaceStateFacts[candidate.state].busy);
      return workspace
        ? `The Workspace “${workspace.title}” is ${workspace.state.replace("-", " ")}.`
        : null;
    },
    close: async () => {
      stopPruning();
      notifier.close();
      presence.close();
      ticker.close();
      await sessions.close();
      await workspaces.stopWatching();
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        if ("closeAllConnections" in server) server.closeAllConnections();
      });
      await backups.close();
      stores.close();
      await claim.release();
    },
  };
}

/**
 * What no agent may open, so that it sees only its own Project's Pages
 * (docs/adr/0007-agents-see-one-project.md): the database, the owner's
 * credential, and the backups in both places.
 */
function ownFiles(dataDir: string, secondCopy: string | null): OffLimits[] {
  return [
    { folder: absolute(dataDir), files: [`${databaseFile}*`, serverFileName, `${backupsDir}/**`] },
    ...(secondCopy ? [{ folder: secondCopy, files: backupFilePatterns }] : []),
  ];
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
