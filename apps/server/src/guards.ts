// The checks every request and WebSocket upgrade passes before routing: Host,
// then Origin, then the credential.

import type { MiddlewareHandler } from "hono";
import type { Credentials } from "./credentials.ts";
import type { Reader } from "./databases/database-table.ts";
import { forThePerson } from "./settings/for-the-person.ts";
import type { Caller } from "./router.ts";
import { sourceOf } from "./source-class.ts";
import { notSignedInPage } from "./web.ts";

export interface GuardEnv {
  Variables: { caller: Caller | null };
}

export interface GuardOptions {
  /** The port the server listens on. Read per request: it is known only after listen. */
  port: () => number;
  /** Extra origins allowed as Host and Origin, such as the Vite dev server. */
  extraOrigins: readonly string[];
  /** `https:` origins of Tailscale Serve or a proxy in front of the listener. */
  publicOrigins: readonly string[];
  credentials: Credentials;
  /** Knows how the person has things written. */
  db: Reader;
  /** Whether a request may pass without a credential. */
  isPublic: (method: string, path: string) => boolean;
}

const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);

export function guards(options: GuardOptions): MiddlewareHandler<GuardEnv> {
  const extraHosts = options.extraOrigins.map((origin) => new URL(origin).host);
  const publicHosts = options.publicOrigins.map((origin) => new URL(origin).host);

  return async (c, next) => {
    const port = options.port();
    const host = c.req.header("host") ?? "";
    const allowedHosts = [`127.0.0.1:${port}`, `localhost:${port}`, ...extraHosts, ...publicHosts];
    if (!allowedHosts.includes(host)) return c.text("Misdirected request", 421);

    // Behind a proxy that rewrites Host, a public page's requests arrive with
    // a loopback Host, so a public origin passes on any allowed Host.
    const isPublicHost = publicHosts.includes(host);
    const origin = c.req.header("origin");
    const isPublicOrigin = origin !== undefined && options.publicOrigins.includes(origin);
    const isUpgrade = c.req.header("upgrade")?.toLowerCase() === "websocket";
    // A bearer caller (the CLI) sends no Origin. A cross-site page can't set
    // Authorization without a CORS preflight, which Loom never grants, so a
    // request with a bearer token and no cookie skips the check.
    const bearerOnly =
      (c.req.header("authorization") ?? "").startsWith("Bearer ") &&
      c.req.header("cookie") === undefined;
    if (!bearerOnly && (isUpgrade || !safeMethods.has(c.req.method))) {
      const ownOrigin = `${isPublicHost ? "https" : "http"}://${host}`;
      if (origin !== ownOrigin && !isPublicOrigin) return c.text("Forbidden origin", 403);
    }

    const from = sourceOf({
      throughProxy: isPublicHost || isPublicOrigin,
      forwardedFor: c.req.header("x-forwarded-for"),
    });
    const caller = options.credentials.callerFrom(
      { cookie: c.req.header("cookie"), authorization: c.req.header("authorization") },
      port,
      from,
    );
    if (!caller && !options.isPublic(c.req.method, c.req.path)) {
      // A page load may only lack the cookie because it came from outside
      // the site; its page finds out (web.ts, notSignedInPage).
      if (c.req.method === "GET" && c.req.header("sec-fetch-dest") === "document") {
        return c.html(forThePerson(options.db, notSignedInPage), 401);
      }
      return c.text("Not signed in", 401);
    }
    // What a call over RPC may do there, the router says.
    const isCall = c.req.path.startsWith("/rpc/");
    if (caller?.forPictures && !safeMethods.has(c.req.method) && !isCall) {
      return c.text("Nothing is changed for a picture", 403);
    }
    c.set("caller", caller);
    await next();
  };
}
