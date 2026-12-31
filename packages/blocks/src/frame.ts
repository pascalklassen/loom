// The frame a custom block runs in: an empty page under a policy that lets its code draw and
// nothing else, and a script that waits for Loom to hand it the code. The code is in no
// address, so nobody can be led to a page that runs it.
//
// Each line of the policy is held by e2e/block-lock.spec.ts, where a hostile block tries to
// get out.

/** Where the server serves the frame, the same for every block. */
export const blockFrameRoute = "/block-frame";

/** What a block may load and reach: what is in its own code. */
const policy = [
  // No origin of its own: no cookie, no storage, no way into the page around it, and to
  // Loom's server it is a stranger. No forms, popups, dialogs or downloads either.
  "sandbox allow-scripts",
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "media-src data: blob:",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'self'",
].join("; ");

export const blockFrameHeaders: Readonly<Record<string, string>> = {
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": policy,
  // The policy says nothing of WebRTC, which gets out through it. This header stops it in
  // Chromium from 152 on; where a browser doesn't know it, Loom runs no block.
  "Connection-Allowlist": "(response-origin)",
  "Cache-Control": "no-cache",
};

/**
 * Takes the first message as the start, from the page around it and nobody else. Writing the
 * document anew keeps its policy, and runs the scripts in the code in their order.
 */
const script = `"use strict";
addEventListener("message", function start(event) {
  if (event.source !== parent || !event.data || event.data.type !== "start") return;
  removeEventListener("message", start);
  const port = event.ports[0];
  const { code, look, language } = event.data;
  const say = (message) => port.postMessage(message);

  const wear = ({ css, side }) => {
    const root = document.documentElement;
    root.classList.remove("light", "dark");
    root.classList.add(side);
    document.getElementById("loom-look").textContent = css;
  };
  port.onmessage = ({ data }) => {
    if (data.type === "look") wear(data.look);
  };

  document.open();
  const before =
    '<!doctype html><html><head><meta charset="utf-8"><style id="loom-look"></style>' +
    "<style>" + ${JSON.stringify("html{background:var(--background);color:var(--foreground);font:var(--text-row,0.875rem)/1.5 var(--interface-font)}body{margin:0}*,::before,::after{box-sizing:border-box}")} + "</style></head><body>";
  const trouble = (words, line) =>
    say({ type: "trouble", words: String(words), ...(line > 0 ? { line } : {}) });
  addEventListener("error", (failed) => trouble(failed.message, failed.lineno));
  addEventListener("unhandledrejection", ({ reason }) =>
    trouble((reason && reason.message) || reason));
  addEventListener("securitypolicyviolation", ({ effectiveDirective, blockedURI, lineNumber }) =>
    trouble("Refused by the lock (" + effectiveDirective + "): " + blockedURI, lineNumber));
  document.write(before);
  document.documentElement.lang = language;
  wear(look);
  // The root's, as it holds the margins that stick out of the body.
  const root = document.documentElement;
  new ResizeObserver(() =>
    say({ type: "height", height: Math.ceil(root.getBoundingClientRect().height) }),
  ).observe(root);
  document.write(code);
  document.close();
});
`;

export const blockFramePage = `<!doctype html><meta charset="utf-8"><title>Block</title><script>${script}</script>`;
