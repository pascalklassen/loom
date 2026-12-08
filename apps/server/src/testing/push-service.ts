// Test helper: a stand-in push service (plan step 6.9). It takes pushes on
// loopback the way FCM or Mozilla's service would, answers with the status a
// test sets, and holds what came in. A subscriber made here has a browser's
// keys, so a test can decrypt each push and check its VAPID signature, as a
// browser and a push service would.

import {
  createDecipheriv,
  createECDH,
  createPublicKey,
  hkdfSync,
  randomBytes,
  verify,
} from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { PushMessage, PushSubscription } from "@loom/contract";

export interface ReceivedPush {
  /** The subscriber's name, from the endpoint's path. */
  to: string;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

export interface Subscriber {
  subscription: PushSubscription;
  /** The push's payload, decrypted with this subscriber's keys. */
  decrypt(push: ReceivedPush): PushMessage;
}

export interface PushService {
  origin: string;
  received: ReceivedPush[];
  /** The status the service answers pushes to `name` with; 201 by default. */
  answer(name: string, status: number): void;
  subscriber(name: string): Subscriber;
  close(): Promise<void>;
}

export async function startPushService(): Promise<PushService> {
  const received: ReceivedPush[] = [];
  const statuses = new Map<string, number>();
  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const to = decodeURIComponent((request.url ?? "").replace(/^\/push\//, ""));
      received.push({ to, headers: request.headers, body: Buffer.concat(chunks) });
      response.statusCode = statuses.get(to) ?? 201;
      response.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    origin,
    received,
    answer: (name, status) => statuses.set(name, status),
    subscriber(name) {
      const browser = createECDH("prime256v1");
      browser.generateKeys();
      const auth = randomBytes(16);
      return {
        subscription: {
          endpoint: `${origin}/push/${encodeURIComponent(name)}`,
          keys: {
            p256dh: browser.getPublicKey().toString("base64url"),
            auth: auth.toString("base64url"),
          },
        },
        decrypt: (push) => JSON.parse(decrypt(push.body, browser, auth)) as PushMessage,
      };
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

/** RFC 8291 from the browser's side: one aes128gcm record. */
function decrypt(body: Buffer, browser: ReturnType<typeof createECDH>, auth: Buffer): string {
  const salt = body.subarray(0, 16);
  const keyLength = body.readUInt8(20);
  const serverKey = body.subarray(21, 21 + keyLength);
  const sealed = body.subarray(21 + keyLength);
  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0"),
    browser.getPublicKey(),
    serverKey,
  ]);
  const ikm = Buffer.from(hkdfSync("sha256", browser.computeSecret(serverKey), auth, keyInfo, 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: aes128gcm\0", 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: nonce\0", 12));
  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(sealed.subarray(-16));
  const record = Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()]);
  // Padding is zeros after the 0x02 delimiter of the last record.
  let end = record.length - 1;
  while (end >= 0 && record[end] === 0) end -= 1;
  if (record[end] !== 0x02) throw new Error("Not a last record");
  return record.subarray(0, end).toString("utf8");
}

/** Checks the push's VAPID token against the key it names; returns its claims. */
export function vapidClaims(push: ReceivedPush): {
  aud: string;
  exp: number;
  sub: string;
  key: string;
} {
  const header = String(push.headers.authorization ?? "");
  const match = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(header);
  if (!match) throw new Error(`Not a VAPID authorization: ${header}`);
  const [, head, claims, signature, key] = match;
  const point = Buffer.from(key!, "base64url");
  const publicKey = createPublicKey({
    key: {
      kty: "EC",
      crv: "P-256",
      x: point.subarray(1, 33).toString("base64url"),
      y: point.subarray(33, 65).toString("base64url"),
    },
    format: "jwk",
  });
  const valid = verify(
    "sha256",
    Buffer.from(`${head}.${claims}`),
    { key: publicKey, dsaEncoding: "ieee-p1363" },
    Buffer.from(signature!, "base64url"),
  );
  if (!valid) throw new Error("The VAPID signature doesn't verify");
  return { ...JSON.parse(Buffer.from(claims!, "base64url").toString()), key: key! };
}
