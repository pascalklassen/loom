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
  // A Property goes on being found by the names it had, which no list of them shows.
  const alsoBy = (renamed, named) => {
    for (const [old, now] of Object.entries(renamed)) {
      if (Object.hasOwn(named, now)) Object.defineProperty(named, old, { value: named[now] });
    }
  };
  let rows;
  const draws = [];
  // Each by itself, so that a fault in one is said and the others go on.
  const give = (draw) => queueMicrotask(() => draw(rows));
  port.onmessage = ({ data }) => {
    if (data.type === "look") wear(data.look);
    if (data.type !== "rows") return;
    const { renamed, ...given } = data.rows;
    alsoBy(renamed, given.properties);
    for (const { values, words, links } of given.rows) {
      for (const named of [values, words, links]) alsoBy(renamed, named);
    }
    rows = given;
    draws.forEach(give);
  };
  // What one press sets, in any number of rows, is one act.
  let toSet = new Map();
  const set = (id, values) => {
    if (toSet.size === 0) {
      queueMicrotask(() => {
        const rows = [...toSet].map(([id, values]) => ({ id, values }));
        toSet = new Map();
        say({ type: "set", rows });
      });
    }
    toSet.set(id, { ...toSet.get(id), ...values });
  };
  // All that a block's code has of Loom.
  Object.defineProperty(globalThis, "loom", {
    value: Object.freeze({
      onRows(draw) {
        if (typeof draw !== "function") throw new TypeError("loom.onRows needs a function");
        if (draws.push(draw) === 1) say({ type: "wants-rows" });
        if (rows) give(draw);
      },
      open: (id) => say({ type: "open", id: String(id) }),
      set: (id, values) => set(String(id), values),
      add: (title, values = {}) => say({ type: "add", title: String(title), values }),
    }),
  });

  document.open();
  const before =
    '<!doctype html><html><head><meta charset="utf-8"><style id="loom-look"></style>' +
    "<style>" + ${JSON.stringify("html{background:var(--background);color:var(--foreground);font:var(--text-row,0.875rem)/1.5 var(--interface-font);print-color-adjust:exact}body{margin:0}*,::before,::after{box-sizing:border-box}")} + "</style></head><body>";
  const trouble = (words, line) =>
    say({ type: "trouble", words: String(words), ...(line > 0 ? { line } : {}) });
  // What counts a script's lines starts at its tag.
  const tags = [...code.matchAll(/<script\\b/gi)].map(
    ({ index }) => code.slice(0, index).split("\\n").length - 1);
  const lineOf = (line) => {
    const nth = tags.length === 1 ? 0 : [...document.scripts].indexOf(document.currentScript);
    return line > 0 && nth in tags ? tags[nth] + line : 0;
  };
  addEventListener("error", ({ error, message, lineno }) =>
    trouble(error instanceof Error ? error : message, lineOf(lineno)));
  addEventListener("unhandledrejection", ({ reason }) =>
    trouble((reason && reason.message) || reason));
  addEventListener("securitypolicyviolation", ({ effectiveDirective, blockedURI }) =>
    trouble("Refused by the lock (" + effectiveDirective + "): " + blockedURI));
  // The keys that are Loom's wherever the person is, unless the block took one.
  addEventListener("keydown", (event) => {
    if (event.defaultPrevented) return;
    const { ctrlKey, metaKey, shiftKey, altKey, target } = event;
    const key = event.key === "Escape" ? event.key : event.key.toLowerCase();
    // What is typed has an undo of its own.
    const isTyped = target.isContentEditable || target.matches("input, textarea");
    const isLooms = key === "Escape" ||
      ((ctrlKey || metaKey) && !altKey &&
        (key === "z" ? !isTyped : !shiftKey && ["f", "k"].includes(key)));
    if (!isLooms) return;
    event.preventDefault();
    say({ type: "key", key, ctrlKey, metaKey, shiftKey });
  });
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
