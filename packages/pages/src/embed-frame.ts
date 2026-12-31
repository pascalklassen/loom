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
  /** What a screen reader says until the website is there. */
  waiting: string;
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

/**
 * What stands under the website until it is drawn, which takes as long as that takes to
 * answer. A website may be drawn for a light page alone, so all of it stands on white.
 */
export const waitingStyle = `html,body{height:100%;margin:0;background:#fff}
iframe{position:relative;display:block;width:100%;height:100%;border:0}
[role=status]{position:fixed;inset:0;margin:auto;width:20px;height:20px;box-sizing:border-box;
border:2px solid #d5d5d2;border-top-color:#6b6a66;border-radius:50%;
animation:turn 1s linear infinite,appear 0s 200ms both}
@keyframes turn{to{transform:rotate(1turn)}}@keyframes appear{from{visibility:hidden}}
@media (prefers-reduced-motion:reduce){[role=status]{animation:appear 0s 200ms both}}`;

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
  const waits = document.createElement("div");
  waits.setAttribute("role", "status");
  waits.ariaLabel = data.waiting;
  website.onload = () => waits.remove();
  website.src = href;
  document.body.replaceChildren(waits, website);
});
`;

export const embedFramePage = `<!doctype html><meta charset="utf-8"><title>Website</title><style>${waitingStyle}</style><body><script>${script}</script>`;
