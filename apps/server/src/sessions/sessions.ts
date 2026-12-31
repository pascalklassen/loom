// Sessions: the agent conversations Loom runs, each with a Transcript. This
// module owns their rows, their state, and their agent sessions, which start on
// the first message, close when idle, and resume from the provider handle.
//
// Every change reaches clients twice: the Session list (`live`) and the
// Session's own stream (`follow`), which also carries its Transcript.

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import {
  hasRepository,
  midTurn,
  providerHandle,
  reasoning as knownReasoning,
  titleFrom,
  toolSet as knownToolSet,
  waitingPoint,
  type AgentEvent,
  type AnsweringClient,
  type FromPages,
  type Mention,
  type Page,
  type PermissionMode,
  type Project,
  type ProviderHandle,
  type Reasoning,
  type SentAttachment,
  type Session,
  type SessionDelta,
  type SessionSnapshot,
  type SessionState,
  type ToolSet,
  type TranscriptEvent,
  type TurnVerdict,
  type UndonePage,
  type WaitingAnswer,
  type WaitingPoint,
  type WorkspaceRefusal,
} from "@loom/contract";
import { t } from "@loom/language";
import {
  AgentAnswerError,
  AgentStartError,
  UnknownToolSetError,
  type AgentAdapter,
  type AgentSession,
} from "../agents/agent.ts";
import type { AgentTools } from "../agents/agent-tool.ts";
import { checkAnswer } from "../agents/waiting-points.ts";
import type { Database, WriteTransaction } from "../db/database.ts";
import { ReadOnlyDatabaseError } from "../db/database.ts";
import { LiveList } from "../live-list.ts";
import { LiveStream } from "../live-stream.ts";
import type { Projects } from "../projects/projects.ts";
import type { SourceNews } from "../tools/source-news.ts";
import { heardWith, withNames } from "./from-pages.ts";
import type { ForAgent, MessageAttachments } from "./message-attachments.ts";
import { instructionsFor } from "./project-instructions.ts";
import { TranscriptStore } from "./transcript-store.ts";
import { forThePerson } from "../settings/for-the-person.ts";
import { saidBy, SpokenError } from "../settings/spoken-error.ts";

/**
 * A request the server refuses, with a message fit to show the person, and,
 * for a refusal a client acts on, its code.
 */
export class SessionError extends SpokenError {
  readonly reason: "invalid" | "not-found" | "conflict";
  readonly refusal: WorkspaceRefusal | undefined;

  constructor(reason: SessionError["reason"], say: () => string, refusal?: WorkspaceRefusal) {
    super(say);
    this.name = "SessionError";
    this.reason = reason;
    this.refusal = refusal;
  }
}

export interface SessionsOptions {
  db: Database;
  projects: Projects;
  adapter: AgentAdapter;
  /**
   * Where an agent that opens no files runs: a folder of Loom's own with nothing in
   * it. It stays the same, since Claude Code keeps conversations by their folder.
   */
  emptyFolder: string;
  /** The pictures and files that go with messages. */
  messages: MessageAttachments;
  /** Loom's own tools for a Session's agent, asked for each time one starts. Default: none. */
  tools?: (sessionId: string) => AgentTools;
  /** Every Page but those in the Trash, which a message can mention. Default: none. */
  pages?: () => readonly Page[];
  /**
   * What a Session's agent hears once, with the first message it takes: of the Page its
   * Workspace was started from. Default: nothing.
   */
  startedFrom?: (session: Session) => string | null;
  /** What was changed in that Page since the agent read it. Default: nothing, ever. */
  sourceNews?: Pick<SourceNews, "isThere" | "take">;
  /** How long an idle Session keeps its agent process. Default 10 minutes. */
  idleCloseMs?: number;
  /** How soon buffered Transcript entries are written. Default 100 ms. */
  flushMs?: number;
  now?: () => number;
}

/** Stands in `project_id` for no Project. No Project's id is empty. */
const noProject = "";

interface SessionRow {
  id: string;
  /** `noProject` for a chat across all Projects: the column takes no null. */
  project_id: string;
  kind: "chat";
  title: string;
  agent: string;
  handle: string | null;
  state: SessionState;
  permission_mode: PermissionMode;
  /** A `ToolSet`, or one only a newer Loom knows. */
  tool_set: string;
  model: string | null;
  /** A `Reasoning`, or one only a newer Loom knows; null for the agent's own. */
  reasoning: string | null;
  last_verdict: TurnVerdict | null;
  last_error: string | null;
  last_turn_at: number | null;
  created_at: number;
  updated_at: number;
  workspace_id: string | null;
  cwd: string | null;
}

/** A level only a newer Loom knows is left to the agent. */
export function reasoningIn(row: { reasoning: string | null }): { reasoning?: Reasoning } {
  const { data } = knownReasoning.safeParse(row.reasoning);
  return data ? { reasoning: data } : {};
}

const fromRow = (row: SessionRow): Session => ({
  id: row.id,
  projectId: row.project_id === noProject ? null : row.project_id,
  kind: row.kind,
  ...(row.workspace_id ? { workspaceId: row.workspace_id } : {}),
  title: row.title,
  agent: row.agent,
  state: row.state,
  permissionMode: row.permission_mode,
  toolSet: knownToolSet.safeParse(row.tool_set).data ?? null,
  ...(row.model ? { model: row.model } : {}),
  ...reasoningIn(row),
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

/** What a new Session needs. */
export interface NewSession {
  /** Null for a chat across all Projects. */
  projectId: string | null;
  permissionMode?: PermissionMode;
  model?: string;
  reasoning?: Reasoning;
  /** A workspace's Session: it works in the workspace's Worktree, `cwd`. */
  workspace?: { id: string; cwd: string };
}

/** What Resume tells an agent that was cut off. */
export const resumeMessage = "Continue.";

/** A Session's title, from its first message (the contract's, shared with clients). */
export { titleFrom };

/** What a Session holds while the server runs. */
interface Runtime {
  readonly stream: LiveStream<SessionSnapshot, SessionDelta>;
  agent: AgentSession | null;
  /** What it started with of its Project's instructions. */
  instructions: string | null;
  /** The agent is ended to start again at once, so no turn of its is cut off. */
  startsAnew: boolean;
  starting: Promise<AgentSession> | null;
  openWaiting: Set<string>;
  idleTimer: NodeJS.Timeout | null;
  /** Settles once the message before is with the agent: they reach it in their order. */
  sending: Promise<void>;
  /** Names the turn under way, or the last one: a call may come in late. */
  turn: string;
  /** The Pages it has written on, while it goes on. */
  editing: ReadonlySet<string>;
}

export class Sessions {
  readonly live: LiveList<Session>;
  readonly #db: Database;
  readonly #projects: Projects;
  readonly #adapter: AgentAdapter;
  readonly #emptyFolder: string;
  readonly #messages: MessageAttachments;
  readonly #tools: SessionsOptions["tools"];
  readonly #pages: () => readonly Page[];
  readonly #startedFrom: NonNullable<SessionsOptions["startedFrom"]>;
  readonly #sourceNews: SessionsOptions["sourceNews"];
  readonly #transcripts: TranscriptStore;
  readonly #idleCloseMs: number;
  readonly #now: () => number;
  readonly #runtimes = new Map<string, Runtime>();
  readonly #waitingListeners = new Set<(sessionId: string, point: WaitingPoint) => void>();
  readonly #changeListeners = new Set<(session: Session) => void>();
  #closing = false;

  constructor(options: SessionsOptions) {
    this.#db = options.db;
    this.#projects = options.projects;
    this.#adapter = options.adapter;
    this.#emptyFolder = options.emptyFolder;
    this.#messages = options.messages;
    this.#tools = options.tools;
    this.#pages = options.pages ?? (() => []);
    this.#startedFrom = options.startedFrom ?? (() => null);
    this.#sourceNews = options.sourceNews;
    this.#transcripts = new TranscriptStore(options.db, { flushMs: options.flushMs ?? 100 });
    this.#idleCloseMs = options.idleCloseMs ?? 10 * 60_000;
    this.#now = options.now ?? Date.now;
    this.live = new LiveList(() => this.list());
    this.#interruptLeftovers();
  }

  /** Calls `listener` each time an agent opens a Waiting point. */
  onWaitingOpened(listener: (sessionId: string, point: WaitingPoint) => void): () => void {
    this.#waitingListeners.add(listener);
    return () => this.#waitingListeners.delete(listener);
  }

  /** Calls `listener` with each Session that is added or changes. */
  onChange(listener: (session: Session) => void): () => void {
    this.#changeListeners.add(listener);
    return () => this.#changeListeners.delete(listener);
  }

  /** The Waiting points open now, newest first. */
  openWaitingPoints(): { sessionId: string; point: WaitingPoint }[] {
    return this.#db
      .all<{ session_id: string; point: string }>(
        "SELECT session_id, point FROM waiting_points WHERE state = 'open' ORDER BY opened_at DESC, id DESC",
      )
      .map((row) => ({
        sessionId: row.session_id,
        point: waitingPoint.parse(JSON.parse(row.point)),
      }));
  }

  /** Newest first. */
  list(): Session[] {
    return this.#db
      .all<SessionRow>("SELECT * FROM sessions ORDER BY created_at DESC, id")
      .map((row) => this.#read(row));
  }

  /** A workspace's Sessions, its threads, newest first. */
  forWorkspace(workspaceId: string): Session[] {
    return this.#db
      .all<SessionRow>(
        "SELECT * FROM sessions WHERE workspace_id = ? ORDER BY created_at DESC, id",
        workspaceId,
      )
      .map((row) => this.#read(row));
  }

  /**
   * Refuses while a Session other than `exceptId` works in the workspace's
   * Worktree: only one may at a time, and one waiting on the person is still
   * mid-turn.
   */
  refuseWhileAnotherWorks(workspaceId: string, exceptId?: string): void {
    const working = this.forWorkspace(workspaceId).some(
      (session) => session.id !== exceptId && midTurn(session.state),
    );
    if (working) {
      throw new SessionError(
        "conflict",
        () => t("refused.chats.otherWorking"),
        "another-session-working",
      );
    }
  }

  get(id: string): Session | undefined {
    const row = this.#db.get<SessionRow>("SELECT * FROM sessions WHERE id = ?", id);
    return row && this.#read(row);
  }

  #read(row: SessionRow): Session {
    const editing = this.#runtimes.get(row.id)?.editing;
    return {
      ...fromRow(row),
      ...(editing?.size ? { editing: [...editing] } : {}),
      ...(this.#sourceNews?.isThere(row.id) ? { sourceChanged: true } : {}),
    };
  }

  /** The Page its Workspace was started from has news for the Session's agent, or no longer. */
  sourceNewsChanged(id: string): void {
    if (this.get(id)) this.#tell(id);
  }

  /** Whether the person said this in a message of the Session, word for word. */
  hasSaid(id: string, words: string): boolean {
    this.#transcripts.flush();
    const said = this.#db.get(
      `SELECT 1 FROM transcript_entries
       WHERE session_id = ? AND type = 'user-message' AND instr(event ->> 'text', ?) > 0`,
      id,
      words,
    );
    return said !== undefined;
  }

  /** What went with the person's messages in the Session, each once. */
  attachmentsOf(id: string): SentAttachment[] {
    this.#transcripts.flush();
    const rows = this.#db.all<{ attachments: string }>(
      `SELECT event -> 'attachments' AS attachments FROM transcript_entries
       WHERE session_id = ? AND type = 'user-message' AND event -> 'attachments' IS NOT NULL
       ORDER BY seq`,
      id,
    );
    const sent = rows.flatMap((row) => JSON.parse(row.attachments) as SentAttachment[]);
    return [...new Map(sent.map((each) => [`${each.id}/${each.name}`, each])).values()];
  }

  /** Loom's name for the Session's turn, which what it changes in Pages goes by. */
  turnOf(id: string): string {
    return this.#runtime(id).turn;
  }

  /** The Session's agent wrote on these Pages, and may go on while its turn does. */
  wroteOn(id: string, pageIds: readonly string[]): void {
    const runtime = this.#runtime(id);
    if (!midTurn(this.get(id)?.state)) return;
    const editing = new Set([...runtime.editing, ...pageIds]);
    if (editing.size === runtime.editing.size) return;
    runtime.editing = editing;
    this.#tell(id);
  }

  /** Whether this turn of the Session's is still under way. */
  isInTurn(id: string, turn: string): boolean {
    return midTurn(this.get(id)?.state) && this.turnOf(id) === turn;
  }

  /** Writes into the Transcript what the person undid of a turn, or did again. */
  undid(id: string, turn: string, pages: UndonePage[]): void {
    this.#record(id, { type: "turn-undone", turn, pages });
    this.#transcripts.flush();
  }

  /** Starts a Chat, working on its first message. */
  async create(
    input: NewSession &
      FromPages & {
        text: string;
        attachments?: readonly SentAttachment[];
      },
  ): Promise<Session> {
    const { text, attachments = [], ...rest } = input;
    const session = this.add({ ...rest, title: titleOf(text, attachments) });
    return this.send(session.id, text, attachments, input);
  }

  /**
   * The Pages the person mentioned in the Session, by their ids. It may read and
   * change each and what is in it: `tools/sight.ts` works out what that is.
   */
  mentionedIn(id: string): string[] {
    return this.#db
      .all<{ page_id: string }>("SELECT page_id FROM session_mentions WHERE session_id = ?", id)
      .map((row) => row.page_id);
  }

  /** A closed Workspace's chats stay to be read; nothing more is said in them. */
  #refuseOnceClosed(id: string): void {
    const { cwd } = this.#db.get<SessionRow>("SELECT * FROM sessions WHERE id = ?", id)!;
    if (cwd && !existsSync(cwd)) {
      throw new SessionError(
        "conflict",
        () => t("refused.chats.workspaceClosed"),
        "workspace-ended",
      );
    }
  }

  /** Adds an idle Session; its agent starts with the first `send`. */
  add(input: NewSession & { title: string }): Session {
    // Decided here, once: a repository added later changes no chat that is there.
    const toolSet = this.#toolSetFor(input.projectId);
    const now = this.#now();
    const id = randomUUID();
    this.#db.write((tx) =>
      tx.run(
        `INSERT INTO sessions (id, project_id, kind, title, agent, handle, state, permission_mode,
           tool_set, model, reasoning, last_verdict, last_error, last_turn_at, created_at, updated_at, workspace_id, cwd)
         VALUES (?, ?, 'chat', ?, ?, NULL, 'idle', ?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?, ?)`,
        id,
        input.projectId ?? noProject,
        input.title,
        this.#adapter.definition.id,
        input.permissionMode ?? "ask",
        toolSet,
        input.model ?? null,
        input.reasoning ?? null,
        now,
        now,
        input.workspace?.id ?? null,
        input.workspace?.cwd ?? null,
      ),
    );
    const session = this.#require(id);
    this.#changed(session);
    return session;
  }

  /**
   * Sends the person's message, starting or resuming the agent when needed. A
   * workspace's Session refuses to start a turn while another works there.
   *
   * The last argument is what the person put in from their Pages. This is the one place that
   * gives a Session the right to a Page it mentions; the words of a message, or of
   * anything the agent reads, never do.
   */
  async send(
    id: string,
    text: string,
    attachments: readonly SentAttachment[] = [],
    { mentions = [], passages = [] }: FromPages = {},
  ): Promise<Session> {
    const session = this.#require(id);
    this.#refuseOnceClosed(id);
    const startsTurn = session.state === "idle" || session.state === "interrupted";
    if (startsTurn && session.workspaceId) this.refuseWhileAnotherWorks(session.workspaceId, id);
    const runtime = this.#runtime(id);
    const pages = mentions.length > 0 || passages.length > 0 ? this.#pages() : [];
    const brought = withNames({ mentions, passages }, pages);
    this.#mention(id, mentions, pages);
    const news = this.#sourceNews?.take(id);
    this.#record(id, {
      type: "user-message",
      text,
      ...(attachments.length > 0 ? { attachments: [...attachments] } : {}),
      ...(mentions.length > 0 ? { mentions: brought.mentions } : {}),
      ...(passages.length > 0 ? { passages: brought.passages } : {}),
      ...(news ? { sourceChanged: news.page } : {}),
    });
    if (startsTurn) this.#update(id, { state: "working" });
    this.#clearIdleTimer(runtime);

    const { promise: isSent, resolve: sent } = Promise.withResolvers<void>();
    const before = runtime.sending;
    runtime.sending = isSent;
    let agent: AgentSession;
    let message: ForAgent;
    try {
      await before;
      const about = this.#hasConversation(id) ? null : this.#startedFrom(session);
      if (startsTurn) await this.#endIfInstructedAnew(runtime, session);
      agent = await this.#ensureAgent(id, runtime);
      const { imagePrompts: takesImages } = this.#adapter.definition.capabilities;
      // The Mentions' places count from the person's first word, so theirs are put in first.
      const heard = [heardWith(text, brought, session), about, news?.text]
        .filter(Boolean)
        .join("\n\n");
      message = await this.#messages.forAgent(session, heard, attachments, { takesImages });
    } catch (error) {
      news?.notHeard();
      const why = forThePerson(this.#db, () =>
        error instanceof AgentStartError || error instanceof SessionError
          ? error.say()
          : t("refused.chats.cantStart", { why: saidBy(error) }),
      );
      this.#record(id, { type: "agent-error", text: why });
      this.#finishTurn(id, "failure", why);
      sent();
      return this.#require(id);
    }
    const outcome = await agent
      .send(message.text, message.images, message.files)
      .then((taken) => {
        // Before the next message goes, which counts on it.
        if (taken !== "rejected") this.#keepHandle(id, agent);
        return taken;
      })
      .finally(() => sent());
    if (outcome === "accepted") news?.heard();
    else {
      news?.notHeard();
      const why = forThePerson(this.#db, () => t("refused.chats.notTaken"));
      this.#record(id, { type: "agent-error", text: why });
      this.#finishTurn(id, "failure", why);
    }
    return this.#require(id);
  }

  /** Gives the Session its right to the Pages the person picked. One that is gone gives none. */
  #mention(id: string, mentions: readonly Mention[], pages: readonly Page[]): void {
    const there = new Set(pages.map((page) => page.id));
    const ids = mentions.map(({ pageId }) => pageId).filter((pageId) => there.has(pageId));
    if (ids.length === 0) return;
    this.#db.write((tx) => {
      for (const pageId of ids) {
        tx.run(
          "INSERT INTO session_mentions (session_id, page_id) VALUES (?, ?) ON CONFLICT DO NOTHING",
          id,
          pageId,
        );
      }
    });
  }

  /**
   * Continues a Session cut off by a restart. Its agent resumes from the
   * provider handle and hears "Continue.": a resumed agent says nothing until
   * it gets a message.
   */
  async resume(id: string): Promise<Session> {
    if (this.#require(id).state !== "interrupted") {
      throw new SessionError("conflict", () => t("refused.chats.notInterrupted"));
    }
    return this.send(id, resumeMessage);
  }

  /**
   * Sets how much the Session's agent reasons, from the next message on; null leaves it
   * to the agent's own settings. Only a start reads those, so an idle agent is closed for
   * it. One in the middle of a turn takes its model's default until it next starts.
   */
  async setReasoning(id: string, reasoning: Reasoning | null): Promise<Session> {
    this.#require(id);
    const runtime = this.#runtime(id);
    // In its turn among the messages: the next one waits for this.
    const { promise: isSet, resolve: set } = Promise.withResolvers<void>();
    const before = runtime.sending;
    runtime.sending = isSet;
    try {
      await before;
      const { agent } = runtime;
      const startsAnew = reasoning === null && !midTurn(this.#require(id).state);
      if (agent && !startsAnew) await agent.setOption({ key: "reasoning", value: reasoning });
      this.#db.write((tx) =>
        tx.run("UPDATE sessions SET reasoning = ? WHERE id = ?", reasoning, id),
      );
      this.#tell(id);
      if (agent && startsAnew) await agent.close();
    } finally {
      set();
    }
    return this.#require(id);
  }

  /** Stops the running turn. An interrupted Session is set back to idle. */
  async stop(id: string): Promise<Session> {
    const session = this.#require(id);
    const runtime = this.#runtimes.get(id);
    if (runtime?.agent && midTurn(session.state)) {
      await runtime.agent.stop();
    } else if (session.state !== "idle") {
      this.#update(id, { state: "idle" });
    }
    return this.#require(id);
  }

  /**
   * Answers a Waiting point. The first answer wins: the point moves from open
   * to answered by compare-and-set before the agent hears anything, so a
   * second answer, from this client or another, is refused. Nothing times out.
   */
  async answer(
    id: string,
    waitingId: string,
    answer: WaitingAnswer,
    by: AnsweringClient,
  ): Promise<Session> {
    this.#require(id);
    const row = this.#db.get<{ point: string; state: string }>(
      "SELECT point, state FROM waiting_points WHERE session_id = ? AND id = ?",
      id,
      waitingId,
    );
    if (!row) throw new SessionError("not-found", () => t("refused.chats.noWaiting"));
    const point = waitingPoint.parse(JSON.parse(row.point));
    try {
      checkAnswer(point, answer);
    } catch (error) {
      if (error instanceof AgentAnswerError) throw new SessionError("invalid", error.say);
      throw error;
    }
    const won = this.#db.write((tx) => {
      const current = tx.get<{ state: string }>(
        "SELECT state FROM waiting_points WHERE session_id = ? AND id = ?",
        id,
        waitingId,
      );
      if (current?.state !== "open") return current?.state ?? "gone";
      tx.run(
        `UPDATE waiting_points SET state = 'answered', answer = ?, answered_by = ?, closed_at = ?
         WHERE session_id = ? AND id = ? AND state = 'open'`,
        JSON.stringify(answer),
        by,
        this.#now(),
        id,
        waitingId,
      );
      return "won";
    });
    if (won !== "won") {
      throw new SessionError("conflict", () =>
        won === "answered" ? t("refused.chats.answered") : t("refused.chats.notWaiting"),
      );
    }
    this.#record(id, { type: "waiting-answered", waitingId, answer, by });

    const runtime = this.#runtime(id);
    runtime.openWaiting.delete(waitingId);
    const outcome = runtime.agent ? await runtime.agent.answer(waitingId, answer) : "not-open";
    if (outcome === "not-open") {
      this.#record(id, {
        type: "agent-error",
        text: forThePerson(this.#db, () => t("refused.chats.stoppedWaiting")),
      });
    }
    if (runtime.openWaiting.size === 0 && this.get(id)?.state === "needs-you") {
      this.#setState(id, "working");
    }
    return this.#require(id);
  }

  /** The Session and its Transcript, then each change; see LiveStream.follow. */
  follow(id: string, resumeFrom: string | undefined, signal?: AbortSignal) {
    this.#require(id);
    return this.#runtime(id).stream.follow(resumeFrom, signal);
  }

  /**
   * Stops the Session's running turn and ends its agent process. Settles when
   * the process is gone, so its folder can be removed. The Session stays and
   * starts again on the next message.
   */
  async release(id: string): Promise<void> {
    const runtime = this.#runtimes.get(id);
    if (!runtime) return;
    this.#clearIdleTimer(runtime);
    const agent = runtime.agent ?? (await runtime.starting?.catch(() => null));
    if (!agent) return;
    const state = this.get(id)?.state;
    if (midTurn(state)) await agent.stop();
    await agent.close();
  }

  /** Ends every agent process at work in a Project, and writes down what they said. */
  async releaseIn(projectId: string): Promise<void> {
    const sessions = this.list().filter((session) => session.projectId === projectId);
    await Promise.all(sessions.map(({ id }) => this.release(id)));
    this.#transcripts.flush();
  }

  /**
   * Deletes a Project's Sessions for good, chats and a Workspace's alike, with
   * their Transcripts, once `releaseIn` has ended their agents. Call what this
   * returns once the transaction has worked.
   */
  forgetProject(tx: WriteTransaction, projectId: string): () => void {
    const ids = tx
      .all<{ id: string }>("SELECT id FROM sessions WHERE project_id = ?", projectId)
      .map(({ id }) => id);
    for (const id of ids) {
      tx.run("DELETE FROM transcript_entries WHERE session_id = ?", id);
      tx.run("DELETE FROM waiting_points WHERE session_id = ?", id);
      tx.run("DELETE FROM sessions WHERE id = ?", id);
    }
    return () => {
      for (const id of ids) {
        this.#runtimes.delete(id);
        this.live.removed(id);
      }
    };
  }

  /** Closes every agent process; turns cut off are marked interrupted. */
  async close(): Promise<void> {
    this.#closing = true;
    await Promise.all(
      [...this.#runtimes].map(async ([id, runtime]) => {
        this.#clearIdleTimer(runtime);
        const agent = runtime.agent ?? (await runtime.starting?.catch(() => null));
        await agent?.close();
        // The process may exit right after this, which would cut the removal off.
        await this.#messages.copies.remove(id);
      }),
    );
    this.#transcripts.close();
  }

  #require(id: string): Session {
    const session = this.get(id);
    if (!session) throw new SessionError("not-found", () => t("refused.chats.none", { id }));
    return session;
  }

  #requireProject(id: string): Project {
    const project = this.#projects.get(id);
    if (!project) throw new SessionError("not-found", () => t("refused.projects.none", { id }));
    return project;
  }

  /** What the agent of a new chat works with. */
  #toolSetFor(projectId: string | null): ToolSet {
    // It sees every Page, so it has nothing that could send anything out.
    if (projectId === null) return "pages";
    return hasRepository(this.#requireProject(projectId)) ? "everything" : "pages-and-web";
  }

  #runtime(id: string): Runtime {
    let runtime = this.#runtimes.get(id);
    if (!runtime) {
      runtime = {
        stream: new LiveStream({
          snapshot: () => ({ session: this.#require(id), entries: this.#transcripts.read(id) }),
        }),
        agent: null,
        instructions: null,
        startsAnew: false,
        starting: null,
        openWaiting: new Set(),
        idleTimer: null,
        sending: Promise.resolve(),
        turn: randomUUID(),
        editing: new Set(),
      };
      this.#runtimes.set(id, runtime);
    }
    return runtime;
  }

  /** Whether the Session's agent has taken a message before, so that its conversation goes on. */
  #hasConversation(id: string): boolean {
    const row = this.#db.get<SessionRow>("SELECT * FROM sessions WHERE id = ?", id);
    return Boolean(row?.handle);
  }

  /** Keeps what the conversation resumes from: there is none until a message was taken. */
  #keepHandle(id: string, agent: AgentSession): void {
    const handle = JSON.stringify(agent.handle);
    this.#db.write((tx) =>
      tx.run("UPDATE sessions SET handle = ? WHERE id = ? AND handle IS NOT ?", handle, id, handle),
    );
  }

  #instructionsOf(projectId: string | null): string | null {
    return projectId === null ? null : instructionsFor(this.#projects.get(projectId));
  }

  /**
   * Ends an agent between two turns whose Project has other instructions by now: only a
   * start tells it of them.
   */
  async #endIfInstructedAnew(runtime: Runtime, { projectId }: Session): Promise<void> {
    if (!runtime.agent || runtime.instructions === this.#instructionsOf(projectId)) return;
    runtime.startsAnew = true;
    try {
      await runtime.agent.close();
    } finally {
      runtime.startsAnew = false;
    }
  }

  #ensureAgent(id: string, runtime: Runtime): Promise<AgentSession> {
    if (runtime.agent) return Promise.resolve(runtime.agent);
    if (this.#closing)
      return Promise.reject(new SessionError("invalid", () => t("refused.chats.shuttingDown")));
    runtime.starting ??= (async () => {
      const row = this.#db.get<SessionRow>("SELECT * FROM sessions WHERE id = ?", id)!;
      const { projectId, toolSet } = fromRow(row);
      if (toolSet === null) throw new UnknownToolSetError();
      if (projectId !== null && !this.#projects.get(projectId)) {
        throw new SessionError("invalid", () => t("refused.chats.projectInTrash"));
      }
      const resume = parseHandle(row.handle);
      // The conversation goes on naming them by their paths.
      const { copies } = this.#messages;
      const opensFiles = row.tool_set === "everything";
      if (opensFiles) await copies.make(id, this.attachmentsOf(id));
      const instructions = this.#instructionsOf(projectId);
      const agent = await this.#adapter.start(
        {
          cwd: this.#folderOf(row),
          permissionMode: row.permission_mode,
          toolSet,
          ...(row.model ? { model: row.model } : {}),
          ...reasoningIn(row),
          ...(resume ? { resume } : {}),
          ...(instructions ? { instructions } : {}),
          ...(this.#tools ? { tools: this.#tools(id) } : {}),
          ...(opensFiles ? { readable: copies.folderOf(id) } : {}),
        },
        (event) => this.#onAgentEvent(id, event),
      );
      runtime.agent = agent;
      runtime.instructions = instructions;
      return agent;
    })().finally(() => {
      runtime.starting = null;
    });
    // One that couldn't start has none to go with it.
    runtime.starting.catch(() => this.#messages.copies.remove(id));
    return runtime.starting;
  }

  /** A Workspace's Worktree, the Project's own folder, or none of the person's. */
  #folderOf(row: SessionRow): string {
    if (row.cwd) return row.cwd;
    if (row.tool_set === "everything") return this.#projects.withRepository(row.project_id).path;
    mkdirSync(this.#emptyFolder, { recursive: true });
    return this.#emptyFolder;
  }

  #onAgentEvent(id: string, event: AgentEvent): void {
    const runtime = this.#runtime(id);
    if (event.type === "turn-started") runtime.turn = randomUUID();
    this.#record(id, event.type === "turn-started" ? { ...event, turn: runtime.turn } : event);
    switch (event.type) {
      case "turn-started":
        this.#clearIdleTimer(runtime);
        this.#setState(id, "working");
        return;
      case "waiting":
        runtime.openWaiting.add(event.waitingPoint.id);
        this.#openWaitingPoint(id, event.waitingPoint);
        this.#setState(id, "needs-you");
        for (const listener of this.#waitingListeners) listener(id, event.waitingPoint);
        return;
      case "waiting-withdrawn":
        runtime.openWaiting.delete(event.waitingId);
        this.#closeWaitingPoints(id, event.waitingId);
        if (runtime.openWaiting.size === 0 && this.get(id)?.state === "needs-you") {
          this.#setState(id, "working");
        }
        return;
      case "turn-ended": {
        runtime.openWaiting.clear();
        this.#closeWaitingPoints(id);
        // A turn the server's own shutdown ended was cut off, not stopped.
        runtime.editing = new Set();
        const verdict =
          this.#closing && event.verdict === "cancelled" ? "interrupted" : event.verdict;
        this.#finishTurn(id, verdict, event.error);
        this.#armIdleTimer(id, runtime);
        return;
      }
      case "ended": {
        runtime.agent = null;
        void this.#messages.copies.remove(id);
        runtime.editing = new Set();
        runtime.openWaiting.clear();
        this.#closeWaitingPoints(id);
        this.#clearIdleTimer(runtime);
        const state = this.get(id)?.state;
        if (midTurn(state) && !runtime.startsAnew) this.#setState(id, "interrupted");
        return;
      }
      default:
        return;
    }
  }

  #openWaitingPoint(id: string, point: WaitingPoint): void {
    this.#db.write((tx) =>
      tx.run(
        `INSERT INTO waiting_points (session_id, id, kind, point, state, opened_at)
         VALUES (?, ?, ?, ?, 'open', ?) ON CONFLICT DO NOTHING`,
        id,
        point.id,
        point.kind,
        JSON.stringify(point),
        this.#now(),
      ),
    );
  }

  /** Marks one open Waiting point withdrawn, or every one of the Session's. */
  #closeWaitingPoints(id: string, waitingId?: string): void {
    this.#db.write((tx) =>
      waitingId === undefined
        ? tx.run(
            "UPDATE waiting_points SET state = 'withdrawn', closed_at = ? WHERE session_id = ? AND state = 'open'",
            this.#now(),
            id,
          )
        : tx.run(
            "UPDATE waiting_points SET state = 'withdrawn', closed_at = ? WHERE session_id = ? AND id = ? AND state = 'open'",
            this.#now(),
            id,
            waitingId,
          ),
    );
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
    this.#tell(id);
  }

  #tell(id: string): void {
    const session = this.#require(id);
    this.#runtimes.get(id)?.stream.publish({ type: "session", session });
    this.#changed(session);
  }

  #changed(session: Session): void {
    this.live.upserted(session);
    for (const listener of this.#changeListeners) listener(session);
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

  /**
   * After a restart no agent runs: a turn left running was cut off, and a
   * Waiting point left open can no longer be answered (the agent asks again
   * when resumed).
   */
  #interruptLeftovers(): void {
    try {
      const orphaned = this.#db.write((tx) => {
        const open = tx.all<{ session_id: string; id: string }>(
          "SELECT session_id, id FROM waiting_points WHERE state = 'open'",
        );
        tx.run(
          "UPDATE waiting_points SET state = 'withdrawn', closed_at = ? WHERE state = 'open'",
          this.#now(),
        );
        const cutOff = tx.all<{ id: string }>(
          "SELECT id FROM sessions WHERE state IN ('working', 'needs-you')",
        );
        tx.run(
          `UPDATE sessions SET state = 'interrupted', last_verdict = 'interrupted', last_error = NULL,
             last_turn_at = ?, updated_at = ? WHERE state IN ('working', 'needs-you')`,
          this.#now(),
          this.#now(),
        );
        return { open, cutOff };
      });
      for (const point of orphaned.open) {
        this.#transcripts.append(
          point.session_id,
          { type: "waiting-withdrawn", waitingId: point.id, reason: "process-ended" },
          this.#now(),
        );
      }
      for (const session of orphaned.cutOff) {
        this.#transcripts.append(
          session.id,
          { type: "turn-ended", verdict: "interrupted" },
          this.#now(),
        );
      }
    } catch (error) {
      if (!(error instanceof ReadOnlyDatabaseError)) throw error;
    }
  }
}

/** A chat's name, by its first message; one without words is called by what came with it. */
export const titleOf = (text: string, attachments: readonly SentAttachment[]): string =>
  titleFrom(text || (attachments[0]?.name ?? ""));

function parseHandle(json: string | null): ProviderHandle | undefined {
  if (!json) return undefined;
  const parsed = providerHandle.safeParse(JSON.parse(json));
  return parsed.success ? parsed.data : undefined;
}
