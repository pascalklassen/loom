// The checks every request and WebSocket upgrade passes before routing
// (docs/decisions/loopback-security.md, "Listener"): Host, then Origin, then
// the credential.

import type { MiddlewareHandler } from "hono";
import type { Credentials } from "./credentials.ts";
import type { Caller } from "./router.ts";

export interface GuardEnv {
  Variables: { caller: Caller | null };
}

export interface GuardOptions {
  /** The port the server listens on. Read per request: it is known only after listen. */
  port: () => number;
  /** Extra origins allowed as Host and Origin, such as the Vite dev server. */
  extraOrigins: readonly string[];
  credentials: Credentials;
  /** Whether a request may pass without a credential. */
  isPublic: (method: string, path: string) => boolean;
}

const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);

export function guards(options: GuardOptions): MiddlewareHandler<GuardEnv> {
  const extraHosts = options.extraOrigins.map((origin) => new URL(origin).host);

  return async (c, next) => {
    const port = options.port();
    const host = c.req.header("host") ?? "";
    const allowedHosts = [`127.0.0.1:${port}`, `localhost:${port}`, ...extraHosts];
    if (!allowedHosts.includes(host)) return c.text("Misdirected request", 421);

    const isUpgrade = c.req.header("upgrade")?.toLowerCase() === "websocket";
    if (isUpgrade || !safeMethods.has(c.req.method)) {
      if (c.req.header("origin") !== `http://${host}`) return c.text("Forbidden origin", 403);
    }

    const caller = options.credentials.callerFrom(
      { cookie: c.req.header("cookie"), authorization: c.req.header("authorization") },
      port,
    );
    if (!caller && !options.isPublic(c.req.method, c.req.path)) {
      return c.text("Not signed in", 401);
    }
    c.set("caller", caller);
    await next();
  };
}
