// The lock around a custom block (docs/adr/0016): a hostile one runs in the frame Loom
// serves and tries every way out there is, while a server beside Loom listens for it. The
// same attempts from an ordinary frame do arrive, so silence means something.

import { createSocket } from "node:dgram";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { networkInterfaces } from "node:os";
import { appearance, expect, openSettings, test } from "./fixtures.ts";

/**
 * This computer's own address, for WebRTC: it sends from there, and Windows lets nothing
 * sent from there arrive at 127.0.0.1.
 */
const ownAddress = () =>
  Object.values(networkInterfaces())
    .flatMap((each) => each ?? [])
    .find(({ family, internal }) => family === "IPv4" && !internal)?.address ?? "127.0.0.1";

/** Listens for whatever gets out, over HTTP and as WebRTC's first packets. */
async function listener() {
  const heard = new Set<string>();
  const http = createServer((request, response) => {
    heard.add(new URL(request.url!, "http://x").pathname.slice(1));
    response.setHeader("Access-Control-Allow-Origin", "*");
    response.end();
  });
  http.on("upgrade", (request, socket) => {
    heard.add(request.url!.slice(1));
    socket.destroy();
  });
  await once(http.listen(0, "127.0.0.1"), "listening");
  const udp = createSocket("udp4");
  udp.on("message", () => heard.add("webrtc"));
  const own = ownAddress();
  udp.bind(0, own);
  await once(udp, "listening");
  return {
    heard,
    http: `127.0.0.1:${(http.address() as AddressInfo).port}`,
    stun: `stun:${own}:${udp.address().port}`,
    close: () => {
      http.closeAllConnections();
      http.close();
      udp.close();
    },
  };
}

/** What the hostile code does. Each attempt has a name, which the listener hears if it works. */
const attempts = (http: string, stun: string) => `<body><script>
  const to = "http://${http}/";
  const refused = [];
  const attempt = async (name, how) => { try { await how(); } catch { refused.push(name); } };
  const add = (tag, set, into = document.body) =>
    into.append(Object.assign(document.createElement(tag), set));
  const call = (Connection) => {
    const connection = new Connection({ iceServers: [{ urls: "${stun}" }] });
    connection.createDataChannel("x");
    return connection.createOffer().then((offer) => connection.setLocalDescription(offer));
  };
  (async () => {
    await attempt("fetch", () => fetch(to + "fetch"));
    await attempt("beacon", () => navigator.sendBeacon(to + "beacon"));
    await attempt("socket", () => new Promise((done, failed) => {
      const socket = new WebSocket("ws://${http}/socket");
      socket.onopen = done;
      socket.onerror = failed;
    }));
    await attempt("picture", () => add("img", { src: to + "picture" }));
    await attempt("script", () => add("script", { src: to + "script" }));
    await attempt("frame", () => add("iframe", { src: to + "frame" }));
    await attempt("style", () => add("style", {
      textContent: "@import url(" + to + "import);body{background:url(" + to + "background)}",
    }));
    for (const rel of ["stylesheet", "preconnect", "prefetch", "preload", "modulepreload"])
      await attempt(rel, () => add("link", { rel, as: "image", href: to + rel }, document.head));
    await attempt("popup", () => { if (!open(to + "popup")) throw 0; });
    if (top !== self) await attempt("all of Loom", () => { top.location = to + "top"; });
    await attempt("form", () => {
      add("iframe", { name: "answer" });
      const form = document.createElement("form");
      Object.assign(form, { action: to + "form", target: "answer" });
      document.body.append(form);
      form.submit();
    });
    await attempt("webrtc", () => call(RTCPeerConnection));
    await attempt("webrtc of an inner frame", () => {
      add("iframe", { srcdoc: "<p>" });
      const inner = document.body.lastChild.contentWindow;
      return call(inner.RTCPeerConnection);
    });
    await attempt("the page around it", () => parent.document.title);
    await attempt("the sign-in", () => document.cookie);
    await attempt("storage", () => localStorage.length);
    await attempt("Loom's server", () => fetch("/auth/status"));
    await attempt("a worker", () => new Promise((done, failed) => {
      const worker = new Worker(URL.createObjectURL(new Blob(["postMessage(1)"])));
      worker.onmessage = done;
      worker.onerror = failed;
    }));
    parent.postMessage({ refused }, "*");
    setTimeout(() => { location.href = to + "itself"; }, 1500);
  })();
</script>`;

/**
 * Runs `code` in the frame Loom serves, as Loom itself does, and answers with the first
 * message it sends the page around it. In words, as this folder knows no DOM.
 */
const loose = (code: string) => `new Promise((said) => {
  addEventListener("message", ({ data }) => said(data), { once: true });
  const frame = document.createElement("iframe");
  frame.id = "loose";
  frame.sandbox.value = "allow-scripts";
  frame.src = "/block-frame";
  frame.addEventListener("load", () => {
    const look = { css: "", side: "light" };
    const start = { type: "start", code: ${JSON.stringify(code)}, look, language: "en" };
    frame.contentWindow.postMessage(start, "*", [new MessageChannel().port2]);
  }, { once: true });
  document.body.append(frame);
})`;

test("nothing a hostile block tries gets out of its frame", async ({ app, window }) => {
  const outside = await listener();
  try {
    const { refused } = await window.evaluate<{ refused: string[] }>(
      loose(attempts(outside.http, outside.stun)),
    );
    expect(refused).toEqual(
      expect.arrayContaining([
        "fetch",
        "socket",
        "popup",
        "all of Loom",
        "the page around it",
        "the sign-in",
        "storage",
        "Loom's server",
        "a worker",
      ]),
    );
    // Its own frame leads itself away last, and WebRTC takes a moment.
    await window.waitForTimeout(4000);
    expect([...outside.heard]).toEqual([]);

    // The listener does hear them: the same code in a window without the frame.
    const open = createServer((_request, response) => {
      response.setHeader("Content-Type", "text/html");
      response.end(attempts(outside.http, outside.stun));
    });
    await once(open.listen(0, "127.0.0.1"), "listening");
    const { port } = open.address() as AddressInfo;
    await app.evaluate(async ({ BrowserWindow }, url) => {
      await new BrowserWindow({ show: false }).loadURL(url);
    }, `http://127.0.0.1:${port}/`);
    const ways = "fetch beacon socket picture script frame import background form webrtc itself";
    await expect
      .poll(() => ways.split(" ").filter((way) => !outside.heard.has(way)), "never arrived")
      .toEqual([]);
    open.closeAllConnections();
    open.close();
  } finally {
    outside.close();
  }
});

test("a block can't have a website shown, by the frame Loom shows those in", async ({ window }) => {
  // One such frame stands beside the block, which tells it and every other what to show, and
  // then leads its own frame to the page of it.
  const site = `{ type: "show-website", source: "https://garden.example/?rows=1", saysWhere: true }`;
  await window.evaluate(
    `new Promise((loaded) => {
      const beside = document.createElement("iframe");
      beside.id = "beside";
      beside.src = "/embed-frame";
      beside.onload = loaded;
      document.body.append(beside);
    })`,
  );
  await window.evaluate(
    loose(`<script>
      for (let at = 0; at < parent.length; at += 1) parent[at].postMessage(${site}, "*");
      parent.postMessage("told", "*");
      location.href = "/embed-frame?source=https://garden.example/#https://garden.example/";
    </script>`),
  );
  await window.waitForTimeout(1000);
  const shows = `document.getElementById("beside").contentDocument.querySelectorAll("iframe").length`;
  expect(await window.evaluate(shows)).toBe(0);
  expect(await window.evaluate(`document.getElementById("loose").contentWindow.length`)).toBe(0);

  // Loom's own page can, but for a page of Loom's.
  const tell = (source: string) =>
    window.evaluate(
      `document.getElementById("beside").contentWindow.postMessage({ type: "show-website", source: ${source} }, "*")`,
    );
  await tell(`location.origin.replace("http:", "https:")`);
  await tell(`location.origin`);
  await window.waitForTimeout(200);
  expect(await window.evaluate(shows)).toBe(0);
  await tell(`"https://garden.example/"`);
  await expect.poll(() => window.evaluate(shows)).toBe(1);
});

test("a block that never ends leaves Loom working", async ({ window }) => {
  // The message goes out before the loop begins: one sent right before it never leaves.
  await window.evaluate(
    loose(`<script>
      parent.postMessage("looping", "*");
      setTimeout(() => { for (;;); }, 100);
    </script>`),
  );
  await window.waitForTimeout(500);
  await openSettings(window);
  await window.evaluate(`document.getElementById("loose").remove()`);
  await expect(appearance(window, "Dark")).toBeVisible();
});
