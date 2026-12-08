// Plan step 6.9: a browser signed in as a Device turns notifications on in
// Settings, sends itself a test, and turns them off. Headless Chromium has no
// notification permission and can't reach a real push service, so the page's
// permission prompt says yes and its PushManager hands back a subscription to
// the stand-in push service. Everything after that is real: the server stores
// it, encrypts the test to it, and signs with its VAPID key.

import { startPushService, vapidClaims } from "../apps/server/src/testing/push-service.ts";
import { expect, openBrowserTab, test } from "./fixtures.ts";

test("a Device turns notifications on, gets a test push, and turns them off", async ({
  app,
  window,
}) => {
  const service = await startPushService();
  const phone = service.subscriber("phone");
  await window.getByTestId("health").filter({ hasText: "Server ok" }).waitFor();
  const { browser, tab } = await openBrowserTab(app);
  try {
    await tab.context().addInitScript((subscription) => {
      // The page's globals; e2e is typed without the DOM library.
      const page = globalThis as unknown as {
        Notification: { requestPermission(): Promise<string> };
      };
      Object.defineProperty(page.Notification, "permission", { get: () => "granted" });
      page.Notification.requestPermission = async () => "granted";
      // The stand-in for the browser's push service: one subscription, to
      // the test's stand-in push service.
      let current: unknown = null;
      const made = {
        endpoint: subscription.endpoint,
        options: { applicationServerKey: null as ArrayBuffer | null },
        toJSON: () => ({ ...subscription, expirationTime: null }),
        unsubscribe: async () => {
          current = null;
          return true;
        },
      };
      const manager = (globalThis as unknown as { PushManager: { prototype: object } }).PushManager
        .prototype as {
        subscribe(options: { applicationServerKey: Uint8Array }): Promise<unknown>;
        getSubscription(): Promise<unknown>;
      };
      manager.getSubscription = async () => current;
      manager.subscribe = async (options) => {
        made.options.applicationServerKey = options.applicationServerKey.slice().buffer;
        current = made;
        return made;
      };
    }, phone.subscription);

    await tab.goto(new URL("/settings", tab.url()).href);
    const row = tab.getByRole("listitem").filter({ hasText: "This browser" });
    await row.getByRole("button", { name: "Get notifications here" }).click();
    await expect(row).toContainText("Notifications on");
    // The desktop window sees it too.
    await window.goto(new URL("/settings", window.url()).href);
    await expect(window.getByRole("listitem").filter({ hasText: "Notifications on" })).toHaveCount(
      1,
    );

    await row.getByRole("button", { name: "Send a test" }).click();
    await expect(tab.getByText(/Test notification sent to/)).toBeVisible();
    const push = service.received.at(-1)!;
    expect(phone.decrypt(push)).toMatchObject({ tag: "test", title: "Loom", path: "/settings" });
    expect(vapidClaims(push).key).toMatch(/^[\w-]{87}$/);

    await row.getByRole("button", { name: "Turn off" }).click();
    await expect(row.getByRole("button", { name: "Get notifications here" })).toBeVisible();
  } finally {
    await browser.close();
    await service.close();
  }
});
