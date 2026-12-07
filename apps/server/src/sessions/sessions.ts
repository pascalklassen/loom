// Sessions (plan step 4.4, docs/decisions/sessions-and-transcripts.md): the
// agent conversations Loom runs, each with a Transcript. This module owns
// their rows, their state, and their agent sessions, which start on the first
// message, close when idle, and resume from the provider handle.
//
// Every change reaches clients twice: the Session list (`live`) and the
// Session's own stream (`follow`), which also carries its Transcript.

import { randomUUID } from "node:crypto";
import {
  providerHandle,
  type AgentEvent,
  type PermissionMode,
  type ProviderHandle,
  type Session,
  type SessionDelta,
  type SessionSnapshot,
  type SessionState,
  type TranscriptEvent,
  type TurnVerdict,
} from "@loom/contract";
import { AgentStartError, type AgentAdapter, type AgentSession } from "../agents/agent.ts";
import type { Database } from "../db/database.ts";
import { ReadOnlyDatabaseError } from "../db/database.ts";
import { LiveList } from "../live-list.ts";
import { LiveStream } from "../live-stream.ts";
import type { Projects } from "../projects/projects.ts";
import { TranscriptStore } from "./transcript-store.ts";

/** A request the server refuses, with a message fit to show the person. */
export class SessionError extends Error {
  readonly reason: "invalid" | "not-found";

  constructor(reason: SessionError["reason"], message: string) {
    super(message);
    this.name = "SessionError";
    this.reason = reason;
  }
}

export interface SessionsOptions {
  db: Database;
  projects: Projects;
  adapter: AgentAdapter;
  /** How long an idle Session keeps its agent process. Default 10 minutes. */
  idleCloseMs?: number;
  /** How soon buffered Transcript entries are written. Default 100 ms. */
  flushMs?: number;
  now?: () => number;
}

interface SessionRow {
  id: string;
  project_id: string;
  kind: "chat";
  title: string;
  agent: string;
  handle: string | null;
  state: SessionState;
  permission_mode: PermissionMode;
  model: string | null;
  last_verdict: TurnVerdict | null;
  last_error: string | null;
  last_turn_at: number | null;
  created_at: number;
  updated_at: number;
}

const fromRow = (row: SessionRow): Session => ({
  id: row.id,
  projectId: row.project_id,
  kind: row.kind,
  title: row.title,
  agent: row.agent,
  state: row.state,
  permissionMode: row.permission_mode,
  ...(row.model ? { model: row.model } : {}),
  lastTurn:
    row.last_verdict && row.last_turn_at !== null
      ? {
          verdict: row.last_verdict,
          ...(row.last_error ? { error: row.last_error } : {}),
          at: row.last_turn_at,
        }
      : null,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/** The first line of a message, short enough for a sidebar. */
export function titleFrom(text: string): string {
  const line = text.trim().split(/\r?\n/, 1)[0] ?? "";
  return line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line;
}

/** What a Session holds while the server runs. */
interface Runtime {
  readonly stream: LiveStream<SessionSnapshot, SessionDelta>;
  agent: AgentSession | null;
  starting: Promise<AgentSession> | null;
  openWaiting: Set<string>;
  idleTimer: NodeJS.Timeout | null;
}

export class Sessions {
  readonly live: LiveList<Session>;
  readonly #db: Database;
  readonly #projects: Projects;
  readonly #adapter: AgentAdapter;
  readonly #transcripts: TranscriptStore;
  readonly #idleCloseMs: number;
  readonly #now: () => number;
  readonly #runtimes = new Map<string, Runtime>();
  #closing = false;

  constructor(options: SessionsOptions) {
    this.#db = options.db;
    this.#projects = options.projects;
    this.#adapter = options.adapter;
    this.#transcripts = new TranscriptStore(options.db, { flushMs: options.flushMs ?? 100 });
    this.#idleCloseMs = options.idleCloseMs ?? 10 * 60_000;
    this.#now = options.now ?? Date.now;
    this.live = new LiveList(() => this.list());
    this.#interruptLeftovers();
  }

  /** Newest first. */
  list(): Session[] {
    return this.#db
      .all<SessionRow>("SELECT * FROM sessions ORDER BY created_at DESC, id")
      .map(fromRow);
  }

  get(id: string): Session | undefined {
    const row = this.#db.get<SessionRow>("SELECT * FROM sessions WHERE id = ?", id);
    return row && fromRow(row);
  }

  /** Starts a Chat in a Project, working on its first message. */
  async create(input: {
    projectId: string;
    text: string;
    permissionMode?: PermissionMode;
    model?: string;
  }): Promise<Session> {
    if (!this.#projects.get(input.projectId)) {
      throw new SessionError("not-found", `There's no Project ${input.projectId}`);
    }
    const now = this.#now();
    const id = randomUUID();
    this.#db.write((tx) =>
      tx.run(
        `INSERT INTO sessions (id, project_id, kind, title, agent, handle, state, permission_mode,
           model, last_verdict, last_error, last_turn_at, created_at, updated_at)
         VALUES (?, ?, 'chat', ?, ?, NULL, 'idle', ?, ?, NULL, NULL, NULL, ?, ?)`,
        id,
        input.projectId,
        titleFrom(input.text),
        this.#adapter.definition.id,
        input.permissionMode ?? "ask",
        input.model ?? null,
        now,
        now,
      ),
    );
    this.live.upserted(this.#require(id));
    return this.send(id, input.text);
  }

  /** Sends the person's message, starting or resuming the agent when needed. */
  async send(id: string, text: string): Promise<Session> {
    const session = this.#require(id);
    const runtime = this.#runtime(id);
    this.#record(id, { type: "user-message", text });
    if (session.state === "idle" || session.state === "interrupted") {
      this.#update(id, { state: "working" });
    }
    this.#clearIdleTimer(runtime);

    let agent: AgentSession;
    try {
      agent = await this.#ensureAgent(id, runtime);
    } catch (error) {
      const message =
        error instanceof AgentStartError || error instanceof SessionError
          ? error.message
          : `The agent couldn't start: ${error instanceof Error ? error.message : String(error)}`;
      this.#record(id, { type: "agent-error", text: message });
      this.#finishTurn(id, "failure", message);
      return this.#require(id);
    }
    const outcome = await agent.send(text);
    if (outcome !== "accepted") {
      const message = "The agent didn't take the message. Send it again.";
      this.#record(id, { type: "agent-error", text: message });
      this.#finishTurn(id, "failure", message);
    }
    return this.#require(id);
  }

  /** Stops the running turn. An interrupted Session is set back to idle. */
  async stop(id: string): Promise<Session> {
    const session = this.#require(id);
    const runtime = this.#runtimes.get(id);
    if (runtime?.agent && (session.state === "working" || session.state === "needs-you")) {
      await runtime.agent.stop();
    } else if (session.state !== "idle") {
      this.#update(id, { state: "idle" });
    }
    return this.#require(id);
  }

  /** The Session and its Transcript, then each change; see LiveStream.follow. */
  follow(id: string, resumeFrom: string | undefined, signal?: AbortSignal) {
    this.#require(id);
    return this.#runtime(id).stream.follow(resumeFrom, signal);
  }

  /** Closes every agent process; turns cut off are marked interrupted. */
  async close(): Promise<void> {
    this.#closing = true;
    await Promise.all(
      [...this.#runtimes.values()].map(async (runtime) => {
        this.#clearIdleTimer(runtime);
        const agent = runtime.agent ?? (await runtime.starting?.catch(() => null));
        await agent?.close();
      }),
    );
    this.#transcripts.close();
  }

  #require(id: string): Session {
    const session = this.get(id);
    if (!session) throw new SessionError("not-found", `There's no Session ${id}`);
    return session;
  }

  #runtime(id: string): Runtime {
    let runtime = this.#runtimes.get(id);
    if (!runtime) {
      runtime = {
        stream: new LiveStream({
          snapshot: () => ({ session: this.#require(id), entries: this.#transcripts.read(id) }),
        }),
        agent: null,
        starting: null,
        openWaiting: new Set(),
        idleTimer: null,
      };
      this.#runtimes.set(id, runtime);
    }
    return runtime;
  }

  #ensureAgent(id: string, runtime: Runtime): Promise<AgentSession> {
    if (runtime.agent) return Promise.resolve(runtime.agent);
    if (this.#closing) return Promise.reject(new SessionError("invalid", "Loom is shutting down."));
    runtime.starting ??= (async () => {
      const row = this.#db.get<SessionRow>("SELECT * FROM sessions WHERE id = ?", id)!;
      const project = this.#projects.get(row.project_id);
      if (!project) throw new SessionError("invalid", "This Session's Project was removed.");
      const resume = parseHandle(row.handle);
      const agent = await this.#adapter.start(
        {
          cwd: project.path,
          permissionMode: row.permission_mode,
          ...(row.model ? { model: row.model } : {}),
          ...(resume ? { resume } : {}),
        },
        (event) => this.#onAgentEvent(id, event),
      );
      runtime.agent = agent;
      if (JSON.stringify(agent.handle) !== row.handle) {
        this.#db.write((tx) =>
          tx.run("UPDATE sessions SET handle = ? WHERE id = ?", JSON.stringify(agent.handle), id),
        );
      }
      return agent;
    })().finally(() => {
      runtime.starting = null;
    });
    return runtime.starting;
  }

  #onAgentEvent(id: string, event: AgentEvent): void {
    const runtime = this.#runtime(id);
    this.#record(id, event);
    switch (event.type) {
      case "turn-started":
        this.#clearIdleTimer(runtime);
        this.#setState(id, "working");
        return;
      case "waiting":
        runtime.openWaiting.add(event.waitingPoint.id);
        this.#setState(id, "needs-you");
        return;
      case "waiting-withdrawn":
        runtime.openWaiting.delete(event.waitingId);
        if (runtime.openWaiting.size === 0 && this.get(id)?.state === "needs-you") {
          this.#setState(id, "working");
        }
        return;
      case "turn-ended": {
        runtime.openWaiting.clear();
        // A turn the server's own shutdown ended was cut off, not stopped.
        const verdict =
          this.#closing && event.verdict === "cancelled" ? "interrupted" : event.verdict;
        this.#finishTurn(id, verdict, event.error);
        this.#armIdleTimer(id, runtime);
        return;
      }
      case "ended": {
        runtime.agent = null;
        runtime.openWaiting.clear();
        this.#clearIdleTimer(runtime);
        const state = this.get(id)?.state;
        if (state === "working" || state === "needs-you") this.#setState(id, "interrupted");
        return;
      }
      default:
        return;
    }
  }

  #finishTurn(id: string, verdict: TurnVerdict, error?: string): void {
    this.#update(id, {
      state: verdict === "interrupted" ? "interrupted" : "idle",
      lastVerdict: verdict,
      lastError: error ?? null,
      lastTurnAt: this.#now(),
    });
  }

  #setState(id: string, state: SessionState): void {
    if (this.get(id)?.state !== state) this.#update(id, { state });
  }

  #update(
    id: string,
    fields: {
      state?: SessionState;
      lastVerdict?: TurnVerdict;
      lastError?: string | null;
      lastTurnAt?: number;
    },
  ): void {
    const now = this.#now();
    this.#db.write((tx) => {
      if (fields.state) tx.run("UPDATE sessions SET state = ? WHERE id = ?", fields.state, id);
      if (fields.lastVerdict) {
        tx.run(
          "UPDATE sessions SET last_verdict = ?, last_error = ?, last_turn_at = ? WHERE id = ?",
          fields.lastVerdict,
          fields.lastError ?? null,
          fields.lastTurnAt ?? now,
          id,
        );
      }
      tx.run("UPDATE sessions SET updated_at = ? WHERE id = ?", now, id);
    });
    const session = this.#require(id);
    this.#runtimes.get(id)?.stream.publish({ type: "session", session });
    this.live.upserted(session);
  }

  #record(id: string, event: TranscriptEvent): void {
    const entry = this.#transcripts.append(id, event, this.#now());
    this.#runtimes.get(id)?.stream.publish({ type: "entry", entry });
  }

  #armIdleTimer(id: string, runtime: Runtime): void {
    this.#clearIdleTimer(runtime);
    runtime.idleTimer = setTimeout(() => {
      runtime.idleTimer = null;
      if (this.get(id)?.state === "idle" && runtime.openWaiting.size === 0) {
        void runtime.agent?.close();
      }
    }, this.#idleCloseMs);
    runtime.idleTimer.unref();
  }

  #clearIdleTimer(runtime: Runtime): void {
    if (runtime.idleTimer) clearTimeout(runtime.idleTimer);
    runtime.idleTimer = null;
  }

  /** After a restart no agent runs, so a turn left running was cut off. */
  #interruptLeftovers(): void {
    try {
      this.#db.write((tx) =>
        tx.run(
          "UPDATE sessions SET state = 'interrupted', updated_at = ? WHERE state IN ('working', 'needs-you')",
          this.#now(),
        ),
      );
    } catch (error) {
      if (!(error instanceof ReadOnlyDatabaseError)) throw error;
    }
  }
}

function parseHandle(json: string | null): ProviderHandle | undefined {
  if (!json) return undefined;
  const parsed = providerHandle.safeParse(JSON.parse(json));
  return parsed.success ? parsed.data : undefined;
}
