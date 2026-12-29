// Test helper: calls of Loom's own tools by a chat's fake agent, with what is
// expected of them: that they work, that they are refused, or that they make a turn.

import type { LoomToolName, ToolPage, TranscriptEvent } from "@loom/contract";
import { expect } from "vitest";
import type { AgentChat } from "./fake-agent.ts";

/** A call that worked. */
export async function did(chat: AgentChat, ...call: Parameters<AgentChat["calls"]>) {
  const answered = await chat.calls(...call);
  expect(answered).toMatchObject({ isError: false });
  return answered;
}

/** Why a call was refused. */
export async function refused(chat: AgentChat, ...call: Parameters<AgentChat["calls"]>) {
  const answered = await chat.calls(...call);
  expect(answered.isError).toBe(true);
  return answered.text;
}

const nameOf = (events: readonly TranscriptEvent[]): string => {
  const started = events.find((event) => event.type === "turn-started");
  if (!started?.turn) throw new Error("The turn has no name");
  return started.turn;
};

/** A turn in which the agent makes these calls, all of which work. */
export async function turnOf(
  chat: AgentChat,
  ...calls: [LoomToolName, unknown][]
): Promise<{ turn: string; made: ToolPage[] }> {
  const text = calls.map(([tool, input]) => `loom ${tool} ${JSON.stringify(input)}`).join("\n");
  const events = await chat.say(text);
  const results = events.filter((event) => event.type === "tool-result");
  expect(results.filter(({ isError }) => isError)).toEqual([]);
  return { turn: nameOf(events), made: results.flatMap(({ pages: about }) => about ?? []) };
}
