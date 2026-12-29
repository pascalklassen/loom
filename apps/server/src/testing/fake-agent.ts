// Test helper: a chat with the fake agent, a turn at a time, over the wire. The
// message `loom <tool> <input as JSON>` has the agent call one of Loom's own
// tools (agents/fake/scenarios.ts), so a test asks for exactly what a model
// might, and sees what it would get.

import { setTimeout as sleep } from "node:timers/promises";
import type {
  FromPages,
  LoomToolName,
  MessageAttachment,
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
  found: number | undefined;
}

export class AgentChat {
  readonly #loom: WsClient;
  readonly #id: string;
  /** The Transcript up to here is of earlier turns. */
  #heard = 0;
  /** What its turn last stopped to ask. */
  #asked: { seq: number; waitingId: string } | null = null;

  private constructor(loom: WsClient, id: string) {
    this.#loom = loom;
    this.#id = id;
  }

  /** A new chat in a Project, or without one across all of them, its first turn done. */
  static async start(
    loom: WsClient,
    projectId: string | null,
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

  /** The first chat of a Workspace, once its first turn is done. */
  static async inWorkspace(loom: WsClient, workspaceId: string): Promise<AgentChat> {
    for (;;) {
      for await (const event of await loom.client.workspace.subscribe({ workspaceId })) {
        const [session] = event.type === "snapshot" ? event.data.sessions : [];
        if (session) return AgentChat.of(loom, session);
        break;
      }
      await sleep(50);
    }
  }

  get id(): string {
    return this.#id;
  }

  /**
   * Sends a message whose turn stops halfway to ask the person, with a line that
   * says "shell …". Answers with how to let it go on to its end.
   */
  async upToAsking(text: string): Promise<() => Promise<TranscriptEvent[]>> {
    await this.#loom.client.session.send({ sessionId: this.#id, text });
    return this.#toAsking();
  }

  /** Lets such a turn go on to the next time it asks. */
  async onToAsking(): Promise<() => Promise<TranscriptEvent[]>> {
    await this.#allow();
    return this.#toAsking(this.#asked!.seq);
  }

  async #toAsking(after = this.#heard): Promise<() => Promise<TranscriptEvent[]>> {
    const { session } = this.#loom.client;
    for await (const event of await session.subscribe({ sessionId: this.#id })) {
      let entries: TranscriptEntry[] = [];
      if (event.type === "snapshot") entries = event.data.entries;
      else if (event.data.type === "entry") entries = [event.data.entry];
      const asked = entries.find(({ seq, event: { type } }) => seq > after && type === "waiting");
      if (asked?.event.type !== "waiting") continue;
      this.#asked = { seq: asked.seq, waitingId: asked.event.waitingPoint.id };
      return async () => {
        await this.#allow();
        return this.#turn();
      };
    }
    throw new Error("The chat's stream ended before it asked");
  }

  async #allow(): Promise<void> {
    const answer = { kind: "option", optionId: "allow" } as const;
    const { waitingId } = this.#asked!;
    await this.#loom.client.session.answer({
      sessionId: this.#id,
      waitingId,
      answer,
      client: "browser",
    });
  }

  /**
   * Sends a message and answers with what happened in its turn, once it has ended.
   * `along` are the Pages and Attachments the person picked for it.
   */
  async say(
    text: string,
    along: FromPages & { attachments?: MessageAttachment[] } = {},
  ): Promise<TranscriptEvent[]> {
    await this.#loom.client.session.send({ sessionId: this.#id, text, ...along });
    return this.#turn();
  }

  /** Has the agent call one of Loom's tools. The input goes as it is, however wrong. */
  async calls(tool: LoomToolName, input: Record<string, unknown> = {}): Promise<ToolAnswered> {
    const events = await this.say(`loom ${tool} ${JSON.stringify(input)}`);
    const result = events.find((event) => event.type === "tool-result");
    if (!result) throw new Error(`No answer came: ${JSON.stringify(events)}`);
    const { output: text, isError, pages, found } = result;
    return { text, isError, pages, found };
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
