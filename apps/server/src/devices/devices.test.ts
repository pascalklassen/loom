import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { deviceExpiryMs, signInLinkTtlMs } from "@loom/contract";
import { Credentials } from "../credentials.ts";
import { openStores, type Stores } from "../db/stores.ts";
import { deviceNameFrom } from "./device-name.ts";
import { DeviceError, Devices } from "./devices.ts";

let dataDir: string;
let stores: Stores;
let now: number;
let devices: Devices;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-devices-"));
  stores = openStores(dataDir);
  now = 1_000_000_000;
  devices = new Devices(stores.db, { now: () => now });
});
afterEach(() => {
  stores.close();
  rmSync(dataDir, { recursive: true, force: true });
});

test("only the token's hash is stored, and the token finds its Device", () => {
  const { device, token } = devices.create("Chrome on Android");
  expect(token).toMatch(/^[\w-]{43}$/); // 256 bits, base64url

  const stored = stores.db.all<Record<string, unknown>>("SELECT * FROM devices");
  expect(JSON.stringify(stored)).not.toContain(token);

  expect(devices.authenticate(token)?.id).toBe(device.id);
  expect(devices.authenticate(`${token}x`)).toBeNull();
});

test("last seen moves at most once a minute, and at once when the address changes", () => {
  const { token } = devices.create("Phone");
  now += 59_000;
  expect(devices.authenticate(token)?.lastSeenAt).toBe(1_000_000_000);
  now += 1_000;
  expect(devices.authenticate(token)?.lastSeenAt).toBe(now);
  now += 1;
  const moved = devices.authenticate(token, "tailnet");
  expect(moved).toMatchObject({ lastSeenAt: now, lastSeenFrom: "tailnet" });
});

test("a Device not seen for 30 days is removed, by sign-in or by prune", () => {
  const removed: string[] = [];
  devices.onRemoved((id) => removed.push(id));
  const old = devices.create("Old");
  const pruned = devices.create("Pruned");
  now += 1_000;
  const fresh = devices.create("Fresh");

  now += deviceExpiryMs - 1_000;
  expect(devices.authenticate(old.token)).toBeNull();
  expect(devices.prune()).toBe(1);
  expect(removed).toEqual([old.device.id, pruned.device.id]);
  expect(devices.list().map((device) => device.id)).toEqual([fresh.device.id]);
});

test("revoke removes the Device and tells listeners; a second revoke is not found", () => {
  const removed: string[] = [];
  devices.onRemoved((id) => removed.push(id));
  const { device, token } = devices.create("Laptop");

  devices.revoke(device.id);
  expect(removed).toEqual([device.id]);
  expect(devices.authenticate(token)).toBeNull();
  expect(() => devices.revoke(device.id)).toThrow(DeviceError);
});

test("rename keeps the token working", () => {
  const { device, token } = devices.create("Chrome on Windows");
  expect(devices.rename(device.id, "Work laptop").name).toBe("Work laptop");
  expect(devices.authenticate(token)?.name).toBe("Work laptop");
  expect(() => devices.rename("missing", "x")).toThrow(DeviceError);
});

const cookie = (value: string) => ({ cookie: `loom_session_7430=${value}` });
const bearer = (value: string) => ({ authorization: `Bearer ${value}` });

test("a cookie names the window, a Device, or nobody; a bearer token only the owner", () => {
  const credentials = new Credentials({ devices });
  const { device, token } = devices.create("Phone");

  expect(credentials.callerFrom(cookie(credentials.secret), 7430)).toEqual({ kind: "person" });
  expect(credentials.callerFrom(cookie(token), 7430)).toEqual({
    kind: "person",
    deviceId: device.id,
  });
  expect(credentials.callerFrom(cookie("nope"), 7430)).toBeNull();
  expect(credentials.callerFrom(cookie(token), 7431)).toBeNull();

  expect(credentials.callerFrom(bearer(credentials.secret), 7430)).toEqual({ kind: "person" });
  expect(credentials.callerFrom(bearer(token), 7430)).toBeNull();
});

test("a sign-in link works for 10 minutes, and a new one spends the old", () => {
  const credentials = new Credentials({ now: () => now });
  const first = credentials.issueLinkCode();
  expect(first.expiresAt).toBe(now + signInLinkTtlMs);
  const second = credentials.issueLinkCode();
  expect(credentials.redeemLoginCode(first.code)).toBe(false);

  now += signInLinkTtlMs - 1;
  const browser = credentials.issueLoginCode();
  expect(credentials.redeemLoginCode(second.code)).toBe(true);
  // A link doesn't spend "Open in browser" codes.
  expect(credentials.redeemLoginCode(browser)).toBe(true);

  const third = credentials.issueLinkCode();
  now += signInLinkTtlMs;
  expect(credentials.redeemLoginCode(third.code)).toBe(false);
});

test.each([
  [
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36",
    "Chrome on Android",
  ],
  [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0",
    "Edge on Windows",
  ],
  [
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
    "Safari on iPhone",
  ],
  [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/141.0.0.0 Safari/537.36",
    "Chrome on Windows",
  ],
  ["Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0", "Firefox on Linux"],
  [undefined, "Browser"],
])("%s is named %s", (agent, name) => {
  expect(deviceNameFrom(agent)).toBe(name);
});
