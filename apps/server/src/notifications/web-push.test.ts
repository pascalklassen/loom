// Web Push's encryption and signing (plan step 6.9) against a stand-in push
// service that decrypts as a browser would and verifies as a push service
// would.

import { createECDH } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { startPushService, vapidClaims, type PushService } from "../testing/push-service.ts";
import {
  acceptableEndpoint,
  encryptPayload,
  generateVapidKeys,
  sendPush,
  vapidKeysFromJwk,
} from "./web-push.ts";

let service: PushService;
beforeAll(async () => {
  service = await startPushService();
});
afterAll(async () => {
  await service?.close();
});

const { keys, jwk } = generateVapidKeys();
const options = {
  keys,
  subject: "mailto:loom@localhost",
  ttlSeconds: 300,
  urgency: "high" as const,
};
const message = {
  title: "shop: approve",
  body: "Write: notes.txt",
  tag: "waiting:w1",
  path: "/",
  open: [],
};

test("a push arrives encrypted to the subscriber, and only its keys open it", async () => {
  const phone = service.subscriber("phone");
  const other = service.subscriber("other");
  expect(await sendPush(phone.subscription, JSON.stringify(message), options)).toBe(201);
  const push = service.received.at(-1)!;
  expect(push.to).toBe("phone");
  expect(push.body.includes(Buffer.from("notes.txt"))).toBe(false);
  expect(phone.decrypt(push)).toEqual(message);
  expect(() => other.decrypt(push)).toThrow(/authenticate data/);
});

test("each push has its own salt and key, so two equal payloads look different", async () => {
  const phone = service.subscriber("twice");
  await sendPush(phone.subscription, JSON.stringify(message), options);
  await sendPush(phone.subscription, JSON.stringify(message), options);
  const [first, second] = service.received.filter((push) => push.to === "twice");
  expect(first!.body.equals(second!.body)).toBe(false);
  expect(phone.decrypt(second!)).toEqual(message);
});

test("the request carries the encoding, a 5-minute TTL, high urgency and a VAPID token", async () => {
  const phone = service.subscriber("headers");
  await sendPush(phone.subscription, "{}", options);
  const push = service.received.at(-1)!;
  expect(push.headers).toMatchObject({
    "content-encoding": "aes128gcm",
    ttl: "300",
    urgency: "high",
  });
  const claims = vapidClaims(push);
  expect(claims).toMatchObject({ aud: service.origin, sub: "mailto:loom@localhost" });
  expect(claims.key).toBe(keys.publicKey);
  expect(claims.exp * 1000 - Date.now()).toBeLessThanOrEqual(24 * 60 * 60 * 1000);
});

test("the push service's status comes back, and a stored key signs the same", async () => {
  const gone = service.subscriber("gone");
  service.answer("gone", 410);
  const again = vapidKeysFromJwk(jwk);
  expect(again.publicKey).toBe(keys.publicKey);
  expect(await sendPush(gone.subscription, "{}", { ...options, keys: again })).toBe(410);
  expect(vapidClaims(service.received.at(-1)!).key).toBe(keys.publicKey);
});

test("a payload too large for one record is refused before it is sent", async () => {
  const phone = service.subscriber("large");
  await expect(sendPush(phone.subscription, "x".repeat(5000), options)).rejects.toThrow(
    /too large/,
  );
});

test("endpoints are https, or http on loopback only", () => {
  expect(acceptableEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
  expect(acceptableEndpoint("http://127.0.0.1:9/push/x")).toBe(true);
  expect(acceptableEndpoint("http://push.example.com/x")).toBe(false);
  expect(acceptableEndpoint("file:///etc/passwd")).toBe(false);
});

test("the encryption matches RFC 8291's worked example (Appendix A)", () => {
  const server = createECDH("prime256v1");
  server.setPrivateKey(Buffer.from("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", "base64url"));
  const body = encryptPayload(
    {
      endpoint: "https://push.example.net/push/JzLQ3raZJfFBR0aqvOMsLrt54w4rJUsV",
      keys: {
        p256dh:
          "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
        auth: "BTBZMqHH6r4Tts7J_aSIgg",
      },
    },
    Buffer.from("When I grow up, I want to be a watermelon"),
    { salt: Buffer.from("DGv6ra1nlYgDCS1FRnbzlw", "base64url"), serverKey: server },
  );
  expect(body.toString("base64url")).toBe(
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
  );
});
