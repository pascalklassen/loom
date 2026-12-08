// Devices: the browsers signed in to this Loom, and the sign-in links that add
// them (plan step 6.2, docs/decisions/loopback-security.md).

import { z } from "zod";
import { liveListOutput } from "./live-list.ts";
import { defineContract, procedure } from "./procedure.ts";

export const deviceId = z.string().min(1);

export const deviceName = z.string().trim().min(1).max(80);

export const device = z.object({
  id: deviceId,
  /** From the browser at sign-in, until the person renames it. */
  name: deviceName,
  /** Milliseconds since the epoch. */
  signedInAt: z.int().nonnegative(),
  lastSeenAt: z.int().nonnegative(),
  /** Where it was last seen from, when the server can tell; shown, never trusted. */
  lastSeenFrom: z.string().nullable(),
  /** It has a push subscription: Loom notifies it (docs/decisions/notifications.md). */
  push: z.boolean(),
});
export type Device = z.infer<typeof device>;

/** A Device not seen for this long is removed, as if revoked. */
export const deviceExpiryMs = 30 * 24 * 60 * 60 * 1000;

/** How long a sign-in link for another device works. */
export const signInLinkTtlMs = 10 * 60 * 1000;

export const signInLink = z.object({
  /** `<origin>/login#<code>`. Works once. */
  url: z.string().min(1),
  expiresAt: z.int().nonnegative(),
});
export type SignInLink = z.infer<typeof signInLink>;

const base64url = z.string().regex(/^[\w-]+=*$/);

/** A browser's `PushSubscription.toJSON()`, less what Loom doesn't use. */
export const pushSubscription = z.object({
  /** The push service's URL for this browser: https, or http on loopback in tests. */
  endpoint: z.url({ protocol: /^https?$/ }).max(2048),
  keys: z.object({
    /** The browser's P-256 public key, uncompressed (65 bytes). */
    p256dh: base64url.max(120),
    /** The 16-byte authentication secret. */
    auth: base64url.max(60),
  }),
});
export type PushSubscription = z.infer<typeof pushSubscription>;

/** What Loom's service worker gets in each push (apps/web/public/sw.js). */
export interface PushMessage {
  title: string;
  body: string;
  /** `waiting:<id>`, or `test`: a newer push with the same tag replaces the older. */
  tag: string;
  /** The place a click opens. */
  path: string;
  /** The tags of the Waiting points still open; the worker closes the others. */
  open: string[];
}

const deviceRef = z.object({ id: deviceId });

export const deviceContract = defineContract({
  /** Every Device, kept live, oldest sign-in first. */
  list: procedure({ permission: "read", callers: ["person"] }).output(liveListOutput(device)),
  /** The Device making this call; null for the desktop window or the CLI. */
  self: procedure({ permission: "read", callers: ["person"] }).output(
    z.object({ deviceId: deviceId.nullable() }),
  ),
  rename: procedure({ permission: "admin", callers: ["person"] })
    .input(z.object({ id: deviceId, name: deviceName }))
    .output(device),
  /** Signs a Device out at once: its calls get 401 and its sockets close. */
  revoke: procedure({ permission: "admin", callers: ["person"] })
    .input(z.object({ id: deviceId }))
    .output(z.object({ id: deviceId })),
  /** A new sign-in link. It spends the previous one if that is still unused. */
  link: procedure({ permission: "admin", callers: ["person"] }).output(signInLink),
  /** The server's VAPID public key, which a browser subscribes with (base64url). */
  pushKey: procedure({ permission: "read", callers: ["person"] }).output(
    z.object({ publicKey: z.string() }),
  ),
  /**
   * Turns push on for the calling Device, with its browser's subscription.
   * BAD_REQUEST from the desktop window or the CLI, which aren't Devices.
   */
  subscribePush: procedure({ permission: "admin", callers: ["person"] })
    .input(pushSubscription)
    .output(device),
  /** Turns push off for a Device, from any signed-in client. */
  unsubscribePush: procedure({ permission: "admin", callers: ["person"] })
    .input(deviceRef)
    .output(device),
  /**
   * Sends a Device a test notification now, whatever the presence. False when
   * the push service refused it; a subscription it no longer knows is dropped.
   */
  testPush: procedure({ permission: "admin", callers: ["person"] })
    .input(deviceRef)
    .output(z.object({ delivered: z.boolean() })),
});
