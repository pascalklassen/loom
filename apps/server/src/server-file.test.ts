// One server per data folder (plan step 6.4): `server.json` is claimed before
// the databases open, names the port and owner token once the server listens,
// and is taken over when the server that wrote it is gone.

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { confirmWindowMs, InterruptPolicy } from "./interrupt.ts";
import { serverFileName, type ServerFile } from "@loom/contract";
import { claimServerFile, DataDirInUseError, readServerFile } from "./server-file.ts";
import { spawnServer } from "./testing/spawn-server.ts";

let dataDir: string;
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-server-file-"));
});
afterEach(() => rmSync(dataDir, { recursive: true, force: true }));

const holder = (fields: Partial<ServerFile>): ServerFile => ({
  pid: process.pid,
  port: 0,
  contractVersion: 0,
  secret: "",
  startedAt: 0,
  ...fields,
});
const write = (file: ServerFile) =>
  writeFileSync(join(dataDir, serverFileName), JSON.stringify(file));

/** A pid that has just exited, so nothing runs under it. */
async function deadPid(): Promise<number> {
  const child = spawn(process.execPath, ["-e", ""]);
  await new Promise((resolve) => child.once("exit", resolve));
  return child.pid!;
}

test("a claim is published with the port and token, and released on stop", async () => {
  const claim = await claimServerFile(dataDir, { pid: 4242 });
  expect(await readServerFile(dataDir)).toMatchObject({ pid: 4242, port: 0, secret: "" });
  await claim.publish(7430, "token");
  expect(await readServerFile(dataDir)).toMatchObject({ pid: 4242, port: 7430, secret: "token" });
  // Windows has no mode bits; the data folder under %APPDATA% is private already.
  const expectedMode = process.platform === "win32" ? 0o666 : 0o600;
  expect(statSync(join(dataDir, serverFileName)).mode & 0o777).toBe(expectedMode);
  await claim.release();
  expect(await readServerFile(dataDir)).toBeNull();
});

test("a live server's claim refuses another", async () => {
  // This test process stands in for a server that is starting (port 0).
  write(holder({ pid: process.pid }));
  await expect(claimServerFile(dataDir, { pid: 4242 })).rejects.toBeInstanceOf(DataDirInUseError);

  const listener = createServer();
  await new Promise<void>((resolve) => listener.listen(0, "127.0.0.1", resolve));
  const port = (listener.address() as { port: number }).port;
  try {
    write(holder({ pid: process.pid, port }));
    await expect(claimServerFile(dataDir, { pid: 4242 })).rejects.toThrow(
      new RegExp(`process ${process.pid}, on http://127.0.0.1:${port}`),
    );
  } finally {
    listener.close();
  }
});

test("a claim left by a dead server, or one whose port is gone, is taken over", async () => {
  write(holder({ pid: await deadPid(), port: 7430 }));
  await (await claimServerFile(dataDir, { pid: 4242 })).release();

  // The pid runs (it was reused), but nothing listens on the recorded port.
  const listener = createServer();
  await new Promise<void>((resolve) => listener.listen(0, "127.0.0.1", resolve));
  const port = (listener.address() as { port: number }).port;
  listener.close();
  write(holder({ pid: process.pid, port }));
  await claimServerFile(dataDir, { pid: 4242 });
  expect(await readServerFile(dataDir)).toMatchObject({ pid: 4242 });

  // A torn or foreign file names no server at all.
  writeFileSync(join(dataDir, serverFileName), "{ torn");
  await claimServerFile(dataDir, { pid: 4343 });
  expect(await readServerFile(dataDir)).toMatchObject({ pid: 4343 });
});

test("a release leaves another server's file alone", async () => {
  const claim = await claimServerFile(dataDir, { pid: 4242 });
  write(holder({ pid: 9999, port: 1 }));
  await claim.release();
  expect(await readServerFile(dataDir)).toMatchObject({ pid: 9999 });
});

// Three servers start in turn, which took over 5 s while the rest of the suite
// kept the machine busy.
test(
  "a second server on the same data folder refuses to start, and says why",
  { timeout: 20_000 },
  async () => {
    const first = await spawnServer([], { dataDir });
    try {
      expect(await readServerFile(dataDir)).toMatchObject({
        pid: first.child.pid,
        port: first.port,
        secret: first.secret,
      });
      await expect(spawnServer([], { dataDir })).rejects.toThrow(
        /server refused: Another Loom server .* is using the data folder/,
      );
    } finally {
      await first.stop();
    }
    // A stopped server leaves the folder free.
    const second = await spawnServer([], { dataDir });
    await second.stop();
  },
);

test("Ctrl+C stops at once when nothing would be cut off, else only when pressed twice", () => {
  let now = 0;
  const policy = new InterruptPolicy(() => now);
  expect(policy.decide(null)).toEqual({ stop: true });

  const first = policy.decide("An agent is working on “Fix login”.");
  expect(first).toMatchObject({ stop: false, warning: expect.stringContaining("Ctrl+C again") });
  now += confirmWindowMs;
  expect(policy.decide("An agent is working on “Fix login”.")).toEqual({ stop: true });

  // A second press after the window only warns again.
  const later = new InterruptPolicy(() => now);
  later.decide("busy");
  now += confirmWindowMs + 1;
  expect(later.decide("busy")).toMatchObject({ stop: false });
});
