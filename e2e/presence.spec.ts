// Plan step 6.8: the desktop window reads the computer's idle time and lock
// through its host, and reports its presence, which the server counts. The
// rules themselves are tested on the server (notifications/presence*.test.ts).

import { expect, test } from "./fixtures.ts";

test("the desktop window reports the computer's presence to the server", async ({ window }) => {
  await window.getByTestId("health").filter({ hasText: "Server ok" }).waitFor();
  expect(await window.evaluate("loomHost.capabilities()")).toContain("systemPresence");
  const system = (await window.evaluate("loomHost.systemPresence()")) as {
    idleMs: number | null;
    locked: boolean;
  };
  // On Linux the idle time counts only once it has read above 0
  // (host-capabilities.ts); until then the page counts its own input.
  if (system.idleMs === null) expect(process.platform).toBe("linux");
  else expect(system.idleMs).toBeGreaterThanOrEqual(0);
  expect(system.locked).toBe(false);

  // The window is the only client, so the owner is present through it alone.
  const present = () =>
    window.evaluate(
      `fetch("/rpc/presence/state", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }).then((response) => response.json()).then((body) => body.json.present)`,
    );
  await expect.poll(present).toBe(true);
});
