// This browser's push subscription (plan step 6.9, docs/decisions/
// notifications.md). Turning notifications on asks the browser's permission,
// subscribes with the server's VAPID key, and hands the subscription to the
// server for this Device.

import type { PushSubscription as LoomPushSubscription } from "@loom/contract";
import { host } from "../host.ts";

/** Whether this page can get notifications, and if not, why. */
export type PushSupport = "ok" | "desktop" | "insecure" | "unsupported" | "blocked";

export function pushSupport(): PushSupport {
  if (host.kind === "desktop") return "desktop";
  if (!isSecureContext) return "insecure";
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  return "ok";
}

/** Subscribes this browser; throws with a message fit to show. */
export async function subscribeThisBrowser(publicKey: string): Promise<LoomPushSubscription> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Notifications aren't allowed for this site in the browser.");
  }
  const registration = await navigator.serviceWorker.ready;
  const key = fromBase64url(publicKey);
  let subscription = await registration.pushManager.getSubscription();
  // A subscription made with another key (another Loom, an old data folder)
  // can't carry this server's pushes.
  if (subscription && !sameKey(subscription.options.applicationServerKey, key)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
  const json = subscription.toJSON();
  return {
    endpoint: json.endpoint ?? subscription.endpoint,
    keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" },
  };
}

/** Drops this browser's subscription, if it has one. */
export async function unsubscribeThisBrowser(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration();
  await (await registration?.pushManager.getSubscription())?.unsubscribe();
}

function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function sameKey(current: ArrayBuffer | null, wanted: Uint8Array): boolean {
  if (!current) return false;
  const bytes = new Uint8Array(current);
  return bytes.length === wanted.length && bytes.every((byte, index) => byte === wanted[index]);
}
