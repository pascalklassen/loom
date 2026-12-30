// The Doctor's "Remote access" check against a stand-in for `tailscale`.

import { expect, test } from "vitest";
import type { HostResult } from "./host-command.ts";
import {
  checkRemoteAccess,
  pointsAt,
  serveTarget,
  type RemoteAccessDeps,
} from "./remote-access.ts";

const name = "desk.example-tailnet.ts.net";
const origin = `https://${name}`;

const ok = (stdout: unknown): HostResult => ({
  exitCode: 0,
  stdout: JSON.stringify(stdout),
  stderr: "",
  failure: null,
});
const missing: HostResult = { exitCode: null, stdout: "", stderr: "", failure: "spawn" };
const running = ok({ BackendState: "Running", Self: { DNSName: `${name}.` } });
const serving = (target: string, hostPort = `${name}:443`) =>
  ok({
    TCP: { "443": { HTTPS: true } },
    Web: { [hostPort]: { Handlers: { "/": { Proxy: target } } } },
  });

async function check(
  overrides: Partial<RemoteAccessDeps> & { status?: HostResult; serve?: HostResult } = {},
) {
  const { status = running, serve = serving("http://127.0.0.1:7430"), ...deps } = overrides;
  const { detail, fix, ...found } = await checkRemoteAccess({
    port: 7430,
    active: [origin],
    stored: [origin],
    tailscale: async (args) => (args[0] === "serve" ? serve : status),
    ...deps,
  });
  return { ...found, detail: detail(), fix: fix && fix() };
}

test("passes when Tailscale Serve sends the public origin to this server", async () => {
  expect(await check()).toMatchObject({ status: "pass", detail: expect.stringContaining(origin) });
});

test("without a public origin it is skipped, with the next step to take", async () => {
  const none = { active: [], stored: [] };
  expect(await check({ ...none, status: missing })).toMatchObject({
    status: "skip",
    detail: expect.stringContaining("install Tailscale"),
  });
  expect(await check(none)).toMatchObject({
    status: "skip",
    detail: expect.stringContaining(`run \`tailscale serve --bg 7430\``),
  });
  expect((await check(none)).detail).toContain(`set ${origin} as the public origin`);
});

test("a public origin saved since start asks for a restart", async () => {
  expect(await check({ active: [] })).toMatchObject({
    status: "fail",
    fix: "Restart Loom, then check again.",
  });
});

test("a proxy other than Tailscale is not checked", async () => {
  const other = ["https://loom.example.com"];
  expect(await check({ active: other, stored: other })).toMatchObject({ status: "skip" });
});

test.each([
  ["Tailscale is missing", { status: missing }, /install Tailscale/i],
  [
    "Tailscale is signed out",
    { status: ok({ BackendState: "NeedsLogin", Self: { DNSName: "" } }) },
    /sign in/,
  ],
  [
    "this computer has another name",
    { status: ok({ BackendState: "Running", Self: { DNSName: "other.example-tailnet.ts.net." } }) },
    /https:\/\/other\.example-tailnet\.ts\.net/,
  ],
  ["nothing is served", { serve: ok({}) }, /tailscale serve --bg 7430/],
  [
    "Serve points elsewhere",
    { serve: serving("http://127.0.0.1:3000") },
    /tailscale serve --bg 7430/,
  ],
])("fails with a fix when %s", async (_label, overrides, fix) => {
  const result = await check(overrides);
  expect(result.status).toBe("fail");
  expect(result.fix).toMatch(fix);
});

test("a public origin on another HTTPS port gets that port in the command", async () => {
  const on8443 = [`${origin}:8443`];
  const result = await check({ active: on8443, stored: on8443, serve: ok({}) });
  expect(result.fix).toContain("tailscale serve --bg --https=8443 7430");
});

test("Serve targets are read from its status and matched to the port", () => {
  expect(serveTarget(serving("http://127.0.0.1:7430").stdout, `${name}:443`)).toBe(
    "http://127.0.0.1:7430",
  );
  expect(serveTarget("not json", `${name}:443`)).toBeNull();
  expect(pointsAt("http://127.0.0.1:7430", 7430)).toBe(true);
  expect(pointsAt("http://localhost:7430/", 7430)).toBe(true);
  expect(pointsAt("7430", 7430)).toBe(true);
  expect(pointsAt("http://127.0.0.1:74301", 7430)).toBe(false);
  expect(pointsAt("http://10.0.0.5:7430", 7430)).toBe(false);
});
