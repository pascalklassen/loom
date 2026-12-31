// A Date in a Page's text, and Claude, over the wire: it writes and reads one as a link to
// the day, and what it did is undone with its turn.

import type { Page } from "@loom/contract";
import { dateValueIn } from "@loom/pages";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { did, turnOf } from "../testing/claude-calls.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { PageWindow } from "../testing/page-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { lineOf, styled, writtenPage } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"]);
  loom = await connectClient(server);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

const datesOn = async ({ id }: Pick<Page, "id">): Promise<string[]> => {
  const window = new PageWindow(loom, id);
  await vi.waitFor(() => expect(window.isOpen).toBe(true));
  const found: string[] = [];
  window.state.doc.descendants((node) => {
    const value = dateValueIn(node);
    if (value !== null) found.push(value);
  });
  window.sync.close();
  return found;
};

test("is read, written and moved by its address, and undone with its turn", async () => {
  const { id: projectId } = await loom.client.project.add({ name: "House" });
  const plan = await writtenPage(loom, { projectId }, "Plan", [
    lineOf(styled("Sow "), { type: "date", attrs: { value: "2027-01-05T14:30 -30m" } }),
  ]);
  const chat = await AgentChat.start(loom, projectId, "full-access");
  expect((await did(chat, "read", { page: plan.id })).text).toContain(
    "Sow [5 Jan 2027, 14:30](/dates/2027-01-05T14:30?remind=30m)",
  );
  const { turn } = await turnOf(chat, [
    "edit",
    {
      edits: [
        {
          page: plan.id,
          passages: [
            {
              old: "Sow [Tuesday](/dates/2027-01-05T14:30?remind=30m)",
              new: "Sow [Friday](/dates/2027-01-08?remind=1dT18:00), rest [after](/dates/2027-01-09)",
            },
          ],
        },
      ],
    },
  ]);
  expect(await datesOn(plan)).toEqual(["2027-01-08 -1dT18:00", "2027-01-09"]);
  await loom.client.session.undoTurn({ sessionId: chat.id, turn, again: false });
  expect(await datesOn(plan)).toEqual(["2027-01-05T14:30 -30m"]);
  // One that says no day stays words.
  const { pages } = await did(chat, "create", {
    pages: [{ title: "New", text: "Rest [some day](/dates/tomorrow)" }],
  });
  expect(await datesOn(pages![0]!)).toEqual([]);
});
