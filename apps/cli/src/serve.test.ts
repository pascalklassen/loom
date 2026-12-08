// `loom serve` (plan step 6.4) from source: it runs the server entry with no
// host, prints a sign-in link that works, and serves the web build.

import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, test } from "vitest";

const main = fileURLToPath(new URL("./main.ts", import.meta.url));
const serverEntry = fileURLToPath(new URL("../../server/src/main.ts", import.meta.url));

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "loom-cli-"));
  mkdirSync(join(dir, "web"));
  writeFileSync(join(dir, "web", "index.html"), "<!doctype html><p>Loom web build</p>");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function loom(args: string[]): ChildProcess {
  return spawn(process.execPath, [main, ...args], {
    env: { ...process.env, LOOM_SERVER_ENTRY: serverEntry, LOOM_WEB_ROOT: join(dir, "web") },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function output(child: ChildProcess): {
  text: () => string;
  until: (pattern: RegExp) => Promise<RegExpMatchArray>;
} {
  let text = "";
  const waiters: (() => void)[] = [];
  const add = (chunk: Buffer) => {
    text += String(chunk);
    for (const wake of waiters.splice(0)) wake();
  };
  child.stdout?.on("data", add);
  child.stderr?.on("data", add);
  return {
    text: () => text,
    until: async (pattern) => {
      for (;;) {
        const match = pattern.exec(text);
        if (match) return match;
        await new Promise<void>((resolve) => waiters.push(resolve));
      }
    },
  };
}

function http(
  url: string,
  options: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<{ status: number; headers: Record<string, unknown>; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      { method: options.method ?? "GET", headers: options.headers },
      (res) => {
        let body = "";
        res.on("data", (chunk) => (body += String(chunk)));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      },
    );
    req.on("error", reject);
    req.end(options.body);
  });
}

test("loom serve prints a sign-in link that opens the web build", async () => {
  const dataDir = join(dir, "data");
  const child = loom(["serve", "--port", "0", "--data-dir", dataDir]);
  const exited = new Promise<number | null>((resolve) => child.once("exit", resolve));
  const out = output(child);
  try {
    const [, origin, code] = await out.until(
      /Sign in within 10 minutes: (http:\/\/127\.0\.0\.1:\d+)\/login#([\w-]{22})/,
    );
    const exchange = await http(`${origin}/auth/exchange`, {
      method: "POST",
      headers: { origin: origin!, "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    expect(exchange.status).toBe(204);
    const cookie = String(exchange.headers["set-cookie"]).split(";")[0]!;
    const page = await http(`${origin}/`, { headers: { cookie } });
    expect(page.status).toBe(200);
    expect(page.body).toContain("Loom web build");
  } finally {
    // Ends the server the way a closed terminal would; `loom` then exits too.
    const { pid } = JSON.parse(readFileSync(join(dataDir, "server.json"), "utf8")) as {
      pid: number;
    };
    process.kill(pid);
  }
  expect(await exited).not.toBeUndefined();
}, 30_000);

test("loom with no command prints its help; an unknown one fails", async () => {
  const help = loom([]);
  const helpOut = output(help);
  expect(await new Promise((resolve) => help.once("exit", resolve))).toBe(0);
  expect(helpOut.text()).toMatch(/^Usage: loom <command>/);

  const unknown = loom(["frobnicate"]);
  const unknownOut = output(unknown);
  expect(await new Promise((resolve) => unknown.once("exit", resolve))).toBe(2);
  expect(unknownOut.text()).toMatch(/Unknown command: frobnicate/);
});
