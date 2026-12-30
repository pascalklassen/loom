// Serves the web build, the sign-in page, and the security headers on every
// response.

import { readFile, stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import type { MiddlewareHandler } from "hono";
import { spoken, t } from "@loom/language";

/** Starts at `default-src 'self'`. */
export const contentSecurityPolicy =
  "default-src 'self'; img-src 'self' blob:; style-src 'self' 'unsafe-inline'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'";

export const securityHeaders: MiddlewareHandler = async (c, next) => {
  await next();
  // A route may set a stricter policy of its own (an image tab's bytes).
  if (!c.res.headers.has("Content-Security-Policy")) {
    c.header("Content-Security-Policy", contentSecurityPolicy);
  }
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  // Over plain HTTP a browser looks up the host of every link that shows, before any
  // click, and an agent may have written words into that name.
  c.header("X-DNS-Prefetch-Control", "off");
};

const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".map": "application/json",
};

/**
 * The page a phone opens from an icon of its own, and keeps to open without this computer
 * (apps/web/src/quick-note/phone). Its service worker answers for what is below it.
 */
const quickNotePage = "/quick-note/";

/**
 * The web app manifests, their icons and the service workers, served without a
 * credential. They are in the web build.
 */
export const installFiles = [
  "/manifest.webmanifest",
  "/sw.js",
  "/icons/icon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  // The Quick note's own icon on a phone.
  "/quick-note/manifest.webmanifest",
  "/quick-note/sw.js",
  "/quick-note/icon.svg",
  "/quick-note/icon-192.png",
  "/quick-note/icon-512.png",
  "/quick-note/icon-maskable-512.png",
] as const;

/**
 * Files from `root`. A path without an extension gets `index.html`, so client
 * routes such as `/projects/<id>` load the app; only the Quick note's page is another.
 */
export function serveWeb(root: string): MiddlewareHandler {
  const base = resolve(root);
  return async (c, next) => {
    if (c.req.method !== "GET" && c.req.method !== "HEAD") return next();
    const path = decodeURIComponent(c.req.path);
    const wanted = resolve(join(base, path));
    if (wanted !== base && !wanted.startsWith(base + sep)) return c.notFound();

    if (`${path}/` === quickNotePage) return c.redirect(quickNotePage);
    const page = path === quickNotePage ? join(wanted, "index.html") : join(base, "index.html");
    const file = extname(path) === "" ? page : wanted;
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) {
      return extname(path) === "" ? c.text("The web app is not built.", 503) : c.notFound();
    }
    const body = await readFile(file);
    const immutable = path.startsWith("/assets/");
    return c.body(body, 200, {
      "Content-Type": contentTypes[extname(file)] ?? "application/octet-stream",
      "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
    });
  };
}

/**
 * `/login#<code>`: names the server, then posts the code to `/auth/exchange`
 * and opens the app. A browser already signed in opens the app at once and
 * leaves the code unspent.
 */
export const loginPage = (): string =>
  statusPage({
    title: t("server.signIn.title"),
    script: "/login.js",
    status: t("server.signIn.now"),
    says: {
      to: t("server.signIn.to", { server: serverHere }),
      already: t("server.signIn.already", { server: serverHere }),
      expired: t("server.signIn.expired", { server: serverHere }),
    },
  });

/** Stands in a page's words where its script puts the server's name. */
const serverHere = "{server}";

/** A page of one line, and what its script may put there instead. */
function statusPage(page: {
  title: string;
  script: string;
  status: string;
  says: Record<string, string>;
}): string {
  const says = Object.entries(page.says).map(([name, text]) => ` data-${name}="${escaped(text)}"`);
  return `<!doctype html>
<html lang="${spoken().slice(0, 2)}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escaped(page.title)}</title>
    <script type="module" src="${page.script}"></script>
  </head>
  <body>
    <p id="status"${says.join("")}>${escaped(page.status)}</p>
  </body>
</html>
`;
}

const escaped = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");

export const loginScript = `const code = location.hash.slice(1);
history.replaceState(null, "", "/login");
const status = document.getElementById("status");
const said = await fetch("/auth/status")
  .then((response) => response.json())
  .catch(() => ({ server: "Loom", signedIn: false }));
const say = (text) => (status.textContent = text.replace("{server}", said.server));
if (said.signedIn) {
  say(status.dataset.already);
  location.replace("/");
} else {
  say(status.dataset.to);
  const response = await fetch("/auth/exchange", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code }),
  });
  if (response.ok) {
    location.replace("/");
  } else {
    say(status.dataset.expired);
  }
}
`;

/**
 * A page load without a credential. Opened from outside the site, such as the
 * installed app's icon, the page arrives without the SameSite=Strict cookie;
 * asked from here, the server sees it. Signed in after all, the page opens
 * itself again from inside, with the cookie. Otherwise it says so.
 */
export const notSignedInPage = (): string =>
  statusPage({
    title: "Loom",
    script: "/relaunch.js",
    status: t("server.signIn.signedOut"),
    says: { reload: t("server.signIn.reload"), signedout: t("server.signIn.openNew") },
  });

export const relaunchScript = `const status = document.getElementById("status");
const said = await fetch("/auth/status")
  .then((response) => response.json())
  .catch(() => null);
const key = "loom-relaunched-at";
let last = 0;
try {
  last = Number(sessionStorage.getItem(key) ?? 0);
} catch {}
// Once in ten seconds at most, so a cookie that still doesn't come can't loop.
if (said?.signedIn && Date.now() - last > 10000) {
  try {
    sessionStorage.setItem(key, String(Date.now()));
  } catch {}
  location.replace(location.href);
} else {
  status.textContent = said?.signedIn ? status.dataset.reload : status.dataset.signedout;
}
`;
