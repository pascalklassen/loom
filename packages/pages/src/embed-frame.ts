// The frame a website of a Page is shown in: a page of Loom's that holds nothing but one
// more frame, for that website. Loom's own page may show only what is Loom's, and that is part
// of the lock around a Custom block (docs/adr/0016): one could lead its frame to any website
// that Loom's page may show, with rows in the address. So this page has a policy of its own.
//
// It takes the address from the page around it alone, in a message, and never from its own
// address. A Custom block that leads its frame here gets an empty page: Loom says other things
// to a block. e2e/block-lock.spec.ts tries it.

/** Where the server serves it, the same for every website. */
export const embedFrameRoute = "/embed-frame";

/** What it is told to show. */
export interface ToEmbedFrame {
  type: "show-website";
  /** What is loaded. */
  source: string;
  /** Whether the website learns the address Loom is opened under. */
  saysWhere: boolean;
}

const policy = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "frame-src https:",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'self'",
].join("; ");

export const embedFrameHeaders: Readonly<Record<string, string>> = {
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": policy,
  "Cache-Control": "no-cache",
};

/**
 * What the website may do there: run and keep its own sign-in, as anywhere. It opens no
 * window, saves no file, asks nothing in a dialog and can't lead Loom's page away.
 */
const mayDo = "allow-scripts allow-same-origin allow-forms allow-presentation";

const script = `"use strict";
addEventListener("message", ({ source, origin, data }) => {
  if (source !== parent || origin !== location.origin) return;
  if (!data || data.type !== "show-website") return;
  const { protocol, host, href } = new URL(data.source);
  // Loom itself is no website to show.
  if (protocol !== "https:" || host === location.host) return;
  const website = document.createElement("iframe");
  website.setAttribute("sandbox", ${JSON.stringify(mayDo)});
  website.allow = "fullscreen; encrypted-media; picture-in-picture";
  website.referrerPolicy = data.saysWhere ? "strict-origin" : "no-referrer";
  website.src = href;
  document.body.replaceChildren(website);
});
`;

export const embedFramePage = `<!doctype html><meta charset="utf-8"><title>Website</title><style>html,body{height:100%;margin:0}iframe{display:block;width:100%;height:100%;border:0}</style><body><script>${script}</script>`;
