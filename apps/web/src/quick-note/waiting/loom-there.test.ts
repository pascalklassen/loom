import { expect, test, vi } from "vitest";
import { isLoomThere } from "./loom-there.ts";

const json =
  (body: unknown, status = 200) =>
  async () =>
    Response.json(body, { status });

test.each([
  ["Loom, signed in", json({ server: "Loom on desk", signedIn: true }), "awake"],
  ["Loom, signed out", json({ server: "Loom on desk", signedIn: false }), "signed-out"],
  ["no network", () => Promise.reject(new TypeError("Failed to fetch")), "asleep"],
  [
    "a tunnel's error page",
    async () => new Response("<h1>Bad gateway</h1>", { status: 502 }),
    "asleep",
  ],
  ["a hotel's sign-in, all well", async () => new Response("<h1>Welcome</h1>"), "asleep"],
  ["another program's status", json({ server: "nginx", signedIn: true }), "asleep"],
  ["another program's JSON", json({ ok: true }), "asleep"],
  ["Loom's words with an error", json({ server: "Loom on desk", signedIn: true }, 503), "asleep"],
] as const)("%s: %s", async (_who, answer, is) => {
  expect(await isLoomThere(answer)).toBe(is);
});

test("a computer that is asleep doesn't answer at all, and isn't waited for", async () => {
  const asked = vi.fn<typeof fetch>(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason));
      }),
  );
  const started = performance.now();
  expect(await isLoomThere(asked)).toBe("asleep");
  expect(performance.now() - started).toBeLessThan(8_000);
}, 10_000);
