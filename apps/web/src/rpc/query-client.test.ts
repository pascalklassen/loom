// @vitest-environment happy-dom
// The browser says it is offline, while Loom's server, often on this very computer, is there.

import { afterEach, expect, test } from "vitest";
import { createQueryClient } from "./query-client.ts";

afterEach(() => void window.dispatchEvent(new Event("online")));

test("offline, a call goes out all the same, and its answer or its failure is heard", async () => {
  const client = createQueryClient();
  client.mount();
  window.dispatchEvent(new Event("offline"));
  const send = (mutationFn: () => Promise<string>) =>
    client.getMutationCache().build(client, { mutationFn }).execute(undefined);
  await expect(send(async () => "a chat")).resolves.toBe("a chat");
  await expect(send(() => Promise.reject(new Error("Failed to fetch")))).rejects.toThrow(
    "Failed to fetch",
  );
  await expect(client.fetchQuery({ queryKey: ["chats"], queryFn: () => "chats" })).resolves.toBe(
    "chats",
  );
  client.unmount();
});
