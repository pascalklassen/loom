// Web Push end to end on the real server (plan step 6.9): a Device subscribes,
// a fake agent opens Waiting points, and the stand-in push service gets them
// encrypted and signed. Presence comes from real client reports, so walking
// away pushes what is still open. A 410 and a revoke both end the
// subscription.

import { existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Project } from "@loom/contract";
import { afterAll, beforeAll, expect, test } from "vitest";
import { makeRepo } from "../testing/git-repo.ts";
import {
  startPushService,
  vapidClaims,
  type PushService,
  type Subscriber,
} from "../testing/push-service.ts";
import { rawRequest, spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let service: PushService;
let server: SpawnedServer;
let owner: WsClient;
let phone: WsClient;
let phoneId: string;
let subscriber: Subscriber;
let project: Project;
let repo: string;

/** Signs a browser in through a sign-in link; returns its cookie. */
async function signIn(): Promise<string> {
  const { url } = await owner.client.device.link();
  const response = await rawRequest(server.port, {
    method: "POST",
    path: "/auth/exchange",
    headers: { origin: server.origin, "content-type": "application/json" },
    body: JSON.stringify({ code: url.split("#")[1] }),
  });
  expect(response.status).toBe(204);
  return String(response.headers["set-cookie"]).split(";")[0]!;
}

const pushesToPhone = () =>
  service.received.filter((push) => push.to === "phone").map((push) => subscriber.decrypt(push));

beforeAll(async () => {
  service = await startPushService();
  server = await spawnServer(["--agent", "fake"]);
  owner = await connectClient(server);
  phone = await connectClient(server, { cookie: await signIn() });
  phoneId = (await phone.client.device.self()).deviceId!;
  subscriber = service.subscriber("phone");
  repo = await makeRepo("shop");
  project = await owner.client.project.add({ path: repo });
}, 60_000);
afterAll(async () => {
  owner?.close();
  phone?.close();
  await server?.stop();
  await service?.close();
  if (repo) rmSync(dirname(repo), { recursive: true, force: true });
});

test("a Device turns push on with its subscription; the desktop window and bad endpoints can't", async () => {
  const device = await phone.client.device.subscribePush(subscriber.subscription);
  expect(device).toMatchObject({ id: phoneId, push: true });
  await expect(owner.client.device.subscribePush(subscriber.subscription)).rejects.toMatchObject({
    code: "BAD_REQUEST",
  });
  await expect(
    phone.client.device.subscribePush({
      ...subscriber.subscription,
      endpoint: "http://push.example.com/x",
    }),
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  expect(existsSync(join(server.dataDir, "vapid.json"))).toBe(true);
});

test("away, a Waiting point reaches the phone encrypted, signed with the server's key", async () => {
  const chat = await owner.client.session.create({
    projectId: project.id,
    text: "approve the write",
  });
  await expect.poll(pushesToPhone, { timeout: 10_000 }).toHaveLength(1);
  const [open] = await owner.client.session.openWaiting();
  expect(pushesToPhone()[0]).toEqual({
    title: "shop: approve the write",
    body: "Write: notes.txt",
    tag: `waiting:${open!.waitingId}`,
    path: `/projects/${project.id}?thread=${chat.id}`,
    open: [`waiting:${open!.waitingId}`],
  });
  const push = service.received.findLast((candidate) => candidate.to === "phone")!;
  expect(vapidClaims(push).key).toBe((await owner.client.device.pushKey()).publicKey);
  expect(push.headers).toMatchObject({ ttl: "300", urgency: "high" });
});

test("present, nothing is pushed; walking away pushes what is still open", async () => {
  const desk = await connectClient(server);
  await desk.client.presence.report({ visible: true, idleMs: 0 });
  const before = pushesToPhone().length;
  await owner.client.session.create({ projectId: project.id, text: "ask which colour" });
  await expect
    .poll(async () => (await owner.client.session.openWaiting()).length, { timeout: 10_000 })
    .toBe(2);
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(pushesToPhone()).toHaveLength(before);

  desk.close();
  await expect.poll(pushesToPhone, { timeout: 10_000 }).toHaveLength(before + 1);
  expect(pushesToPhone().at(-1)).toMatchObject({ body: "Which fruit do you prefer?" });
});

test("a test push arrives; a push service that forgot the phone turns its push off", async () => {
  expect(await owner.client.device.testPush({ id: phoneId })).toEqual({ delivered: true });
  expect(pushesToPhone().at(-1)).toMatchObject({ tag: "test", title: "Loom" });

  service.answer("phone", 410);
  expect(await owner.client.device.testPush({ id: phoneId })).toEqual({ delivered: false });
  const devices = await owner.client.device.list();
  const first = await devices.next();
  await devices.return?.();
  const listed = (first.value as { data: { id: string; push: boolean }[] }).data;
  expect(listed.find((device) => device.id === phoneId)?.push).toBe(false);
  service.answer("phone", 201);
});

test("revoking a Device drops its subscription with it", async () => {
  await phone.client.device.subscribePush(subscriber.subscription);
  const count = service.received.length;
  await owner.client.device.revoke({ id: phoneId });
  expect(await owner.client.device.testPush({ id: phoneId })).toEqual({ delivered: false });
  expect(service.received).toHaveLength(count);
});
