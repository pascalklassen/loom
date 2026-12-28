// Test helper: a chat with the fake agent, a turn at a time, over the wire. The
// message `loom <tool> <input as JSON>` has the agent call one of Loom's own
// tools (agents/fake/scenarios.ts), so a test asks for exactly what a model
// might, and sees what it would get.

import type {
  FromPages,
  LoomToolName,
  PermissionMode,
  Session,
  ToolPage,
  TranscriptEntry,
  TranscriptEvent,
} from "@loom/contract";
import type { WsClient } from "./ws-client.ts";

/** What a tool answered. */
export interface ToolAnswered {
  text: string;
  isError: boolean;
  pages: ToolPage[] | undefined;
}

export class AgentChat {
  readonly #loom: WsClient;
  readonly #id: string;
  /** The Transcript up to here is of earlier turns. */
  #heard = 0;

  private constructor(loom: WsClient, id: string) {
    this.#loom = loom;
    this.#id = id;
  }

  /** A new chat in a Project, its first turn done. */
  static async start(
    loom: WsClient,
    projectId: string,
    permissionMode: PermissionMode = "ask",
  ): Promise<AgentChat> {
    const made = await loom.client.session.create({ projectId, permissionMode, text: "hello" });
    return AgentChat.of(loom, made);
  }

  /** One that is there, such as a Workspace's, once it is done with its turn. */
  static async of(loom: WsClient, { id }: Pick<Session, "id">): Promise<AgentChat> {
    const chat = new AgentChat(loom, id);
    await chat.#turn();
    return chat;
  }

  /**
   * Sends a message and answers with what happened in its turn, once it has ended.
   * `picked` are the Pages the person picked for it.
   */
  async say(text: string, picked: FromPages = {}): Promise<TranscriptEvent[]> {
    await this.#loom.client.session.send({ sessionId: this.#id, text, ...picked });
    return this.#turn();
  }

  /** Has the agent call one of Loom's tools. The input goes as it is, however wrong. */
  async calls(tool: LoomToolName, input: Record<string, unknown> = {}): Promise<ToolAnswered> {
    const events = await this.say(`loom ${tool} ${JSON.stringify(input)}`);
    const result = events.find((event) => event.type === "tool-result");
    if (!result) throw new Error(`No answer came: ${JSON.stringify(events)}`);
    return { text: result.output, isError: result.isError, pages: result.pages };
  }

  /** The events after those heard already, once the last turn there is has ended. */
  async #turn(): Promise<TranscriptEvent[]> {
    const stream = await this.#loom.client.session.subscribe({ sessionId: this.#id });
    const turn: TranscriptEntry[] = [];
    try {
      for await (const event of stream) {
        if (event.type === "snapshot") {
          turn.push(...event.data.entries.filter(({ seq }) => seq > this.#heard));
        } else if (event.data.type === "entry") turn.push(event.data.entry);
        const last = (type: string) => turn.findLastIndex((entry) => entry.event.type === type);
        if (last("turn-ended") <= last("user-message")) continue;
        this.#heard = turn.at(-1)!.seq;
        return turn.map(({ event: happened }) => happened);
      }
    } finally {
      await stream.return?.();
    }
    throw new Error("The chat's stream ended in the middle of a turn");
  }
}
