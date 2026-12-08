// Web Push, on node:crypto alone (plan step 6.9, docs/decisions/notifications.md):
//
// - the payload is encrypted to the browser's subscription (RFC 8291, with
//   RFC 8188's aes128gcm), so the push service carries it unread;
// - the request is signed with Loom's VAPID key (RFC 8292), which the
//   browser subscribed with, so only this server can push to it.
//
// The caller decides what to send and when. Nothing here logs a payload.

import {
  createCipheriv,
  createECDH,
  createPrivateKey,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  sign,
  type JsonWebKey,
  type KeyObject,
} from "node:crypto";
import type { PushSubscription } from "@loom/contract";

/** Loom's VAPID key pair. */
export interface VapidKeys {
  /** The uncompressed P-256 public key, base64url: what browsers subscribe with. */
  publicKey: string;
  privateKey: KeyObject;
}

/** A new VAPID key pair, and its JWK form for storing. */
export function generateVapidKeys(): { keys: VapidKeys; jwk: JsonWebKey } {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = privateKey.export({ format: "jwk" });
  return { keys: vapidKeysFromJwk(jwk), jwk };
}

export function vapidKeysFromJwk(jwk: JsonWebKey): VapidKeys {
  const privateKey = createPrivateKey({ key: jwk, format: "jwk" });
  const publicKey = Buffer.concat([
    Buffer.of(0x04),
    Buffer.from(jwk.x!, "base64url"),
    Buffer.from(jwk.y!, "base64url"),
  ]).toString("base64url");
  return { publicKey, privateKey };
}

/** One record holds the whole payload; push services accept up to 4096 bytes. */
const recordSize = 4096;

/**
 * The aes128gcm body for `plaintext`, encrypted to `subscription`. `salt` and
 * `serverKey` are for tests; each push otherwise gets fresh ones.
 */
export function encryptPayload(
  subscription: PushSubscription,
  plaintext: Uint8Array,
  options: { salt?: Buffer; serverKey?: ReturnType<typeof createECDH> } = {},
): Buffer {
  const browserKey = Buffer.from(subscription.keys.p256dh, "base64url");
  const authSecret = Buffer.from(subscription.keys.auth, "base64url");
  const server = options.serverKey ?? createECDH("prime256v1");
  if (!options.serverKey) server.generateKeys();
  const serverKey = server.getPublicKey();
  const salt = options.salt ?? randomBytes(16);

  // RFC 8291 §3.4: the input keying material, from ECDH and the auth secret.
  const sharedSecret = server.computeSecret(browserKey);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), browserKey, serverKey]);
  const ikm = Buffer.from(hkdfSync("sha256", sharedSecret, authSecret, keyInfo, 32));
  // RFC 8188 §2.2: the content key and nonce.
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: aes128gcm\0", 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: nonce\0", 12));

  // One record: the payload, then 0x02 to mark it the last.
  const record = Buffer.concat([plaintext, Buffer.of(0x02)]);
  if (record.length + 16 > recordSize) throw new Error("The push payload is too large");
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const sealed = Buffer.concat([cipher.update(record), cipher.final(), cipher.getAuthTag()]);

  const header = Buffer.alloc(16 + 4 + 1);
  salt.copy(header, 0);
  header.writeUInt32BE(recordSize, 16);
  header.writeUInt8(serverKey.length, 20);
  return Buffer.concat([header, serverKey, sealed]);
}

const jwtPart = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** The `Authorization` header for a push to `endpoint` (RFC 8292). */
export function vapidAuthorization(
  endpoint: string,
  keys: VapidKeys,
  options: { subject: string; now?: number },
): string {
  const now = Math.floor((options.now ?? Date.now()) / 1000);
  const unsigned = `${jwtPart({ typ: "JWT", alg: "ES256" })}.${jwtPart({
    aud: new URL(endpoint).origin,
    // Push services refuse tokens that live longer than a day.
    exp: now + 12 * 60 * 60,
    sub: options.subject,
  })}`;
  const signature = sign("sha256", Buffer.from(unsigned), {
    key: keys.privateKey,
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");
  return `vapid t=${unsigned}.${signature}, k=${keys.publicKey}`;
}

export interface PushOptions {
  keys: VapidKeys;
  /** Who runs this server, for the push service: a mailto: or https: URL. */
  subject: string;
  /** Seconds the push service keeps an undelivered push. */
  ttlSeconds: number;
  urgency: "very-low" | "low" | "normal" | "high";
}

/** Sends one push. Resolves to the push service's status: 201 is delivered. */
export async function sendPush(
  subscription: PushSubscription,
  payload: string,
  options: PushOptions,
): Promise<number> {
  const body = encryptPayload(subscription, Buffer.from(payload));
  const response = await fetch(subscription.endpoint, {
    method: "POST",
    headers: {
      authorization: vapidAuthorization(subscription.endpoint, options.keys, options),
      "content-encoding": "aes128gcm",
      "content-type": "application/octet-stream",
      ttl: String(options.ttlSeconds),
      urgency: options.urgency,
    },
    body,
    signal: AbortSignal.timeout(15_000),
  });
  await response.body?.cancel();
  return response.status;
}

/** Whether `endpoint` may get pushes: https, or plain http on loopback (tests). */
export function acceptableEndpoint(endpoint: string): boolean {
  if (!URL.canParse(endpoint)) return false;
  const url = new URL(endpoint);
  if (url.protocol === "https:") return true;
  return url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
}
