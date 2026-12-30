// Workspaces: one change in one Project, made in its own Worktree by its Sessions, one
// working at a time. This module walks a workspace through its states: the Worktree,
// the Project's setup, its first Session, and closing.
//
// The list (`live`) changes when a workspace's state does. Each workspace's own stream
// (`follow`) also carries its setup output as it is printed, and its Sessions' changes.

import { randomUUID } from "node:crypto";
import type {
  CommandRun,
  DiffHunk,
  DiffSide,
  FileDiff,
  CommitResult,
  GitCommit,
  GitFileDiff,
  GitStatus,
  FromPages,
  Page,
  PermissionMode,
  Reasoning,
  Session,
  WorkspaceChanges,
  WorkspaceCommand,
  WorkspaceLanding,
  LandingRoute,
  PageSource,
  Workspace,
  WorkspaceDelta,
  WorkspaceSnapshot,
  WorkspaceState,
  WorkspaceAction,
  WorkspaceCreateInput,
  WorkspaceRefusal,
  WorkspaceSource,
  SentAttachment,
} from "@loom/contract";
import {
  openWorkspaceFrom,
  isTemplate,
  workspaceActions,
  workspaceSession,
  workspaceStateFacts,
  workspaceTitle,
} from "@loom/contract";
import { t } from "@loom/language";
import { AgentCallError, type AgentAdapter } from "../agents/agent.ts";
import type { Database, WriteTransaction } from "../db/database.ts";
import { CommandError } from "../git/git-runner.ts";
import {
  watchCheckout,
  type CheckoutWatch,
  type WatchCheckout,
} from "../files/checkout-watcher.ts";
import { ReadOnlyDatabaseError } from "../db/database.ts";
import { LiveList } from "../live-list.ts";
import { LiveStream } from "../live-stream.ts";
import type { Projects } from "../projects/projects.ts";
import { reasoningIn, titleOf, type Sessions } from "../sessions/sessions.ts";
import {
  WorktreeError,
  type CommandRun as WorktreeCommandRun,
  type Worktree,
  type Worktrees,
} from "../worktrees/worktrees.ts";
import { workingTreeHash } from "../worktrees/worktrees.ts";
import { LandingError, landByPullRequest, landLocally, type LandSpec } from "./landing.ts";
import { checkoutRelative } from "../files/checkout-path.ts";
import { GitStatusFeed } from "./git-status-feed.ts";
import { pullRequestBranches } from "./create-from-search.ts";
import { writeResult, type LandedCommit } from "./result.ts";
import type { Moved, SourceTasks } from "./source-task.ts";
import { WorkspaceError, refused } from "./workspace-error.ts";
import { changedFiles, fileDiff, forkPoint } from "./workspace-changes.ts";
import {
  commitStaged,
  draftPrompt,
  hasStaged,
  hasUnresolved,
  messageFrom,
  recentCommits,
} from "./workspace-commits.ts";
import {
  gitFileDiff,
  gitStatus,
  moveHunk,
  stagePaths,
  statusPaths,
  unstagePaths,
} from "./workspace-git.ts";
import { titleInWords } from "../pages/title-in-words.ts";
import { forThePerson } from "../settings/for-the-person.ts";
import { saidBy } from "../settings/spoken-error.ts";

/** Why a busy Workspace can't do it now. */
function busyWith(state: WorkspaceState): string {
  if (state === "creating" || state === "landing" || state === "closing") {
    return t(`refused.workspaces.busy.${state}`);
  }
  return state === "setting-up"
    ? t("refused.workspaces.busy.settingUp")
    : t("refused.workspaces.busy.other");
}

/** Why `action` was refused, in words for the person. */
function refusalMessage(
  action: WorkspaceAction,
  refusal: WorkspaceRefusal,
  state: WorkspaceState,
): string {
  switch (refusal) {
    case "in-progress":
      return busyWith(state);
    case "workspace-ended":
      return state === "failed"
        ? t("refused.workspaces.couldntStart")
        : t("refused.workspaces.closed");
    case "agent-not-started":
      return t("refused.workspaces.agentNotStarted");
    case "agent-working":
      return t("refused.workspaces.agentWorks");
    case "check-running":
      return action === "runCheck"
        ? t("refused.workspaces.checkRunsAlready")
        : t("refused.workspaces.checkRuns");
    case "no-failed-check":
      return t("refused.workspaces.noFailedCheck");
    case "not-ready":
      switch (action) {
        case "retrySetup":
          return t("refused.workspaces.retryAfterFailure");
        case "startAnyway":
          return t("refused.workspaces.startAnyway");
        case "runSetup":
          return t("refused.workspaces.setupWhileOpen");
        case "stopCheck":
          return t("refused.workspaces.noCheckRuns");
        case "land":
          return t("refused.workspaces.landWhileOpen");
        case "stage":
          return t("refused.workspaces.stageWhileOpen");
        case "save":
          return t("refused.workspaces.saveWhileOpen");
        case "commit":
          return t("refused.workspaces.commitWhileOpen");
        default:
          return t("refused.workspaces.nothingToWorkIn");
      }
    default:
      return t("refused.workspaces.notNow");
  }
}

export interface WorkspacesOptions {
  db: Database;
  projects: Projects;
  sessions: Sessions;
  worktrees: Worktrees;
  /** Watches a Worktree's files while its workspace has subscribers. */
  watch?: WatchCheckout;
  /**
   * Makes the one-shot model calls a commit message is drafted with, and a Result
   * written. Without it drafting refuses, and there is no Result.
   */
  agent?: Pick<AgentAdapter, "complete">;
  /** A Page that isn't in the Trash, for one to start from. Default: none. */
  page?: (id: string) => Page | undefined;
  /** What moves the Task one was started from. Asked for late: Pages need Workspaces first. */
  tasks?: () => SourceTasks;
  now?: () => number;
}

/** How long drafting a commit message, or writing a Result, may take. */
const draftTimeoutMs = 120_000;

/** How many commits `recentCommits` answers when the caller doesn't say. */
const defaultRecentCommits = 20;

interface WorkspaceRow {
  id: string;
  project_id: string;
  title: string;
  prompt: string;
  /** JSON: what goes with the first message, in the contract's `sentAttachment` shape. */
  prompt_attachments: string | null;
  /** JSON: the Pages it mentions and words of Pages that go along, as the contract's `FromPages`. */
  prompt_from_pages: string | null;
  permission_mode: PermissionMode;
  model: string | null;
  /** As a Session's. */
  reasoning: string | null;
  state: WorkspaceState;
  worktree_id: string | null;
  session_id: string | null;
  last_error: string | null;
  created_at: number;
  updated_at: number;
  /** JSON in the contract's `workspaceLanding` shape. */
  landing: string | null;
  /** JSON in the contract's `workspaceSource` shape. */
  source: string | null;
  /** The Result's words. */
  result: string | null;
  /** 1 when they are the person's own. */
  result_by_person: number;
  /** JSON: how to put its Task back (`Moved`), while closing it without landing would. */
  moved_task: string | null;
}

const attachmentsOf = (row: WorkspaceRow): SentAttachment[] =>
  JSON.parse(row.prompt_attachments ?? "[]") as SentAttachment[];
const hasFirstMessage = (row: WorkspaceRow): boolean =>
  row.prompt !== "" || attachmentsOf(row).length > 0;

/** Output kept in memory for a workspace's stream; older output is dropped. */
const maxLiveOutputChars = 256 * 1024;

/**
 * How long after a watch that ended by itself the next one starts: the longer, up to
 * the last, the more of them ended soon after they started.
 */
const firstPauseMs = 1000;
const longestPauseMs = 60_000;

/** A check that runs longer than this is stopped. */
export const checkTimeoutMs = 30 * 60_000;

interface Runtime {
  readonly stream: LiveStream<WorkspaceSnapshot, WorkspaceDelta>;
  output: Record<WorkspaceCommand, string>;
  /** Aborts the setup that runs now. */
  setupAbort: AbortController | null;
  /** Aborts the check that runs now. */
  checkAbort: AbortController | null;
  /** Settles once that check has ended and is noted. */
  check: Promise<void> | null;
  /** The step running in the background, so close can wait for it. */
  step: Promise<void> | null;
  /** Watches the Worktree's files while the stream has subscribers. */
  watch: CheckoutWatch | null;
  /** Set while the watch ended by itself and the next one waits to start. */
  watchAgain: ReturnType<typeof setTimeout> | null;
  /** How long the next one waits if this one ends soon too. */
  pauseMs: number;
  /** The watches stopping: a Worktree is removed only once they have. */
  unwatched: Promise<void>;
  /** Sends the Worktree's git status as it changes. */
  gitStatus: GitStatusFeed;
}

/** One Result under way: it counts only as long as it is the one in `#writing`. */
interface Writing {
  abort: AbortController;
  /** Settles once the call has ended, whatever came of it. */
  ended: Promise<void>;
}

export class Workspaces {
  readonly live: LiveList<Workspace>;
  readonly #db: Database;
  readonly #projects: Projects;
  readonly #sessions: Sessions;
  readonly #worktrees: Worktrees;
  readonly #watch: WatchCheckout;
  readonly #agent: Pick<AgentAdapter, "complete"> | undefined;
  readonly #page: (id: string) => Page | undefined;
  readonly #tasks: (() => SourceTasks) | undefined;
  readonly #now: () => number;
  readonly #runtimes = new Map<string, Runtime>();
  /** The landed workspaces Claude is writing a Result for. */
  readonly #writing = new Map<string, Writing>();

  constructor(options: WorkspacesOptions) {
    this.#db = options.db;
    this.#projects = options.projects;
    this.#sessions = options.sessions;
    this.#worktrees = options.worktrees;
    this.#watch = options.watch ?? watchCheckout;
    this.#agent = options.agent;
    this.#page = options.page ?? (() => undefined);
    this.#tasks = options.tasks;
    this.#now = options.now ?? Date.now;
    this.live = new LiveList(() => this.list());
    this.#sessions.onChange((session) => {
      if (!session.workspaceId) return;
      this.#runtimes.get(session.workspaceId)?.stream.publish({ type: "session", session });
    });
  }

  /** Newest first. */
  list(): Workspace[] {
    return this.#db
      .all<WorkspaceRow>("SELECT * FROM workspaces ORDER BY created_at DESC, id")
      .map((row) => this.#toWorkspace(row));
  }

  get(id: string): Workspace | undefined {
    const row = this.#row(id);
    return row && this.#toWorkspace(row);
  }

  /** The workspace and its setup output, then each change; see LiveStream.follow. */
  follow(id: string, resumeFrom: string | undefined, signal?: AbortSignal) {
    this.#require(id);
    return this.#runtime(id).stream.follow(resumeFrom, signal);
  }

  /**
   * Starts a workspace. It returns at once; the Worktree, setup and the first
   * Session follow. Without a first message no Session starts, and the
   * workspace opens for the person to work in. Refused when it is made from a
   * Page that has an open one: the database says so, so of two at once one is.
   */
  create(
    input: Omit<WorkspaceCreateInput, "images" | "attachments"> & {
      attachments?: readonly SentAttachment[];
    },
  ): Workspace {
    this.#projects.withRepository(input.projectId);
    const { source, ...rest } = input;
    const title =
      workspaceTitle({
        ...rest,
        source: source?.kind === "page" ? { title: this.#startsFrom(source) } : source,
      }) || input.attachments?.[0]?.name;
    if (!title) {
      throw new WorkspaceError("invalid", () => t("refused.workspaces.needsStart"));
    }
    const id = randomUUID();
    const now = this.#now();
    const insert = (tx: WriteTransaction) => {
      tx.run(
        `INSERT INTO workspaces (id, project_id, title, prompt, prompt_attachments, prompt_from_pages,
           permission_mode, model, reasoning, state, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'creating', ?, ?, ?)`,
        id,
        input.projectId,
        title,
        input.text ?? "",
        input.attachments?.length ? JSON.stringify(input.attachments) : null,
        input.mentions?.length || input.passages?.length
          ? JSON.stringify({ mentions: input.mentions, passages: input.passages })
          : null,
        input.permissionMode ?? "ask",
        input.model ?? null,
        input.reasoning ?? null,
        source ? JSON.stringify(source) : null,
        now,
        now,
      );
      this.#withTask(id, (tasks, pageId) => {
        const moved = tasks.started(pageId, id);
        if (moved) this.#noteMoved(tx, id, moved);
      });
    };
    try {
      this.#db.write(insert);
    } catch (error) {
      if (source?.kind === "page") this.#refuseSecond(source);
      throw error;
    }
    const workspace = this.#require(id);
    this.live.upserted(workspace);
    this.#inBackground(id, () =>
      this.#build(id, {
        ...(input.baseBranch ? { baseBranch: input.baseBranch } : {}),
        ...(input.branch ? { existingBranch: input.branch } : {}),
        ...(input.branchName ? { branchName: input.branchName } : {}),
        runSetup: input.runSetup ?? true,
      }),
    );
    return workspace;
  }

  /** What the Page to start from is called. Refuses one that is gone, a Database, or a Template. */
  #startsFrom({ pageId }: PageSource): string {
    const page = this.#page(pageId);
    if (!page) {
      throw new WorkspaceError("not-found", () => t("refused.workspaces.pageGone"));
    }
    if (page.database) {
      throw new WorkspaceError("invalid", () =>
        t("refused.workspaces.fromDatabase", { page: titleInWords(page) }),
      );
    }
    if (page.template !== undefined) {
      throw new WorkspaceError("invalid", () =>
        isTemplate(page)
          ? t("refused.workspaces.fromTemplate", { page: titleInWords(page) })
          : t("refused.workspaces.fromInTemplate", { page: titleInWords(page) }),
      );
    }
    return forThePerson(this.#db, () => titleInWords(page));
  }

  /** Refuses a Page that is the Source of an open Workspace, and says which. */
  #refuseSecond(source: PageSource): void {
    const open = openWorkspaceFrom(this.list(), source.pageId);
    if (!open) return;
    const page = this.#startsFrom(source);
    const isThere = this.#projects.get(open.projectId) !== undefined;
    throw refused("page-has-workspace", () =>
      isThere
        ? t("refused.workspaces.second", { page, workspace: open.title })
        : t("refused.workspaces.secondInTrash", { page, workspace: open.title }),
    );
  }

  /** The Page the workspace was started from, if it was: its id, whether or not it is still there. */
  sourcePage(id: string): string | null {
    const row = this.#row(id);
    const source = row && sourceOf(row);
    return source?.kind === "page" ? source.pageId : null;
  }

  /** The workspace's Sessions, its threads, newest first. */
  sessions(id: string): Session[] {
    this.#requireRow(id);
    return this.#sessions.forWorkspace(id);
  }

  /**
   * Starts another thread: a Session in the Worktree, working on `text`, which
   * becomes the workspace's current Session. Refused while another works there.
   */
  async startSession(
    id: string,
    input: FromPages & {
      text: string;
      attachments?: readonly SentAttachment[];
      permissionMode?: PermissionMode;
      /** Null for the agent's own default. */
      model?: string | null;
      /** Null for what the agent's own settings say. */
      reasoning?: Reasoning | null;
    },
  ): Promise<Session> {
    const row = this.#allow(id, "startSession");
    const worktree = this.#liveWorktree(id);
    // Before the Session is added, so a refused one leaves nothing behind.
    this.#sessions.refuseWhileAnotherWorks(id);
    const model = input.model === undefined ? row.model : input.model;
    const session = this.#sessions.add({
      projectId: row.project_id,
      title: titleOf(input.text, input.attachments ?? []),
      permissionMode: input.permissionMode ?? row.permission_mode,
      ...(model ? { model } : {}),
      ...reasoningIn(input.reasoning === undefined ? row : { reasoning: input.reasoning }),
      workspace: { id, cwd: worktree.path },
    });
    this.#set(id, { session_id: session.id });
    return this.#sessions.send(session.id, input.text, input.attachments, input);
  }

  /**
   * Runs the Project's setup in an open Workspace: again, or for the first
   * time when it was skipped. The Workspace is open again once it passes.
   */
  runSetup(id: string): Workspace {
    const row = this.#allow(id, "runSetup");
    if (!this.#projects.get(row.project_id)?.setupCommand) {
      throw new WorkspaceError("conflict", () => t("refused.workspaces.noSetup"));
    }
    this.#inBackground(id, () => this.#setupThenStart(id));
    return this.#require(id);
  }

  /**
   * Refuses a create that would fail once under way, so the person hears why
   * before the Workspace exists: a PR from a fork, a base branch that is
   * nowhere, a new branch name that is invalid or taken, or a branch of the
   * person's (or the PR's) that is checked out already or doesn't exist; or a
   * Page that can't be started from, or has an open Workspace.
   */
  async assertMakeable(input: WorkspaceCreateInput): Promise<void> {
    const project = this.#projects.withRepository(input.projectId);
    if (input.source?.kind === "page") {
      this.#startsFrom(input.source);
      this.#refuseSecond(input.source);
    }
    const pr =
      input.source?.kind === "pr"
        ? await pullRequestBranches(project.path, input.source.number)
        : null;
    try {
      await this.#worktrees.check({
        projectId: project.id,
        ...(input.baseBranch ? { baseBranch: input.baseBranch } : {}),
        ...(input.branch ? { existingBranch: input.branch } : {}),
        ...(input.branchName ? { branchName: input.branchName } : {}),
        ...(pr ? { baseBranch: pr.base, existingBranch: pr.head } : {}),
      });
    } catch (error) {
      if (error instanceof WorktreeError) throw new WorkspaceError(error.reason, error.say);
      throw error;
    }
  }

  /** Runs setup again after it failed. */
  retrySetup(id: string): Workspace {
    this.#allow(id, "retrySetup");
    this.#inBackground(id, () => this.#setupThenStart(id));
    return this.#require(id);
  }

  /** Starts the Session although setup failed. */
  startAnyway(id: string): Workspace {
    this.#allow(id, "startAnyway");
    this.#inBackground(id, () => this.#startSession(id));
    return this.#require(id);
  }

  /** The files the workspace changed, against where it forked from the base branch. */
  async changes(id: string): Promise<WorkspaceChanges> {
    this.#allow(id, "changes");
    const worktree = this.#liveWorktree(id);
    const base = await forkPoint(worktree.path, worktree.baseRef);
    return { base, files: await changedFiles(worktree.path, base) };
  }

  /** Where the workspace's files are, while the lifecycle lets them be read. */
  worktreePath(id: string): string {
    this.#allow(id, "changes");
    return this.#liveWorktree(id).path;
  }

  /** The Worktree's folder, for saving a file into it: only while the lifecycle allows `save`. */
  savablePath(id: string): string {
    this.#allow(id, "save");
    return this.#liveWorktree(id).path;
  }

  /** One changed file, before and now. NOT_FOUND when the workspace didn't change it. */
  async fileDiff(id: string, path: string): Promise<FileDiff> {
    this.#allow(id, "changes");
    const worktree = this.#liveWorktree(id);
    const base = await forkPoint(worktree.path, worktree.baseRef);
    const file = (await changedFiles(worktree.path, base)).find((entry) => entry.path === path);
    if (!file)
      throw new WorkspaceError("not-found", () => t("refused.workspaces.fileUnchanged", { path }));
    return fileDiff(worktree.path, base, file);
  }

  /** The Worktree's git status: staged, unstaged and conflicted files. */
  async gitStatus(id: string): Promise<GitStatus> {
    this.#allow(id, "changes");
    return gitStatus(this.#liveWorktree(id).path);
  }

  /** One file's staged or unstaged change. */
  async gitDiff(id: string, path: string, side: DiffSide): Promise<GitFileDiff> {
    this.#allow(id, "changes");
    return gitFileDiff(this.#liveWorktree(id).path, checkoutRelative(path), side);
  }

  /**
   * Stages `paths` as the Worktree has them, or everything, and answers the
   * new status, which followers get too. NOT_FOUND for a path with nothing to
   * stage.
   */
  async stage(id: string, paths: readonly string[] | "all"): Promise<GitStatus> {
    this.#allow(id, "stage");
    const root = this.#liveWorktree(id).path;
    if (paths !== "all") {
      const known = statusPaths(await gitStatus(root));
      const clean = paths.map(checkoutRelative).find((path) => !known.has(path));
      if (clean)
        throw new WorkspaceError("not-found", () =>
          t("refused.workspaces.nothingToStage", { path: clean }),
        );
    }
    await stagePaths(root, paths === "all" ? "all" : paths.map(checkoutRelative));
    return this.#runtime(id).gitStatus.now();
  }

  /** Unstages `paths`, or everything, and answers the new status, which followers get too. */
  async unstage(id: string, paths: readonly string[] | "all"): Promise<GitStatus> {
    this.#allow(id, "stage");
    const root = this.#liveWorktree(id).path;
    await unstagePaths(root, paths === "all" ? "all" : paths.map(checkoutRelative));
    return this.#runtime(id).gitStatus.now();
  }

  /**
   * Stages one hunk of the file's unstaged diff (`from` "unstaged"), or
   * unstages one of its staged diff (`from` "staged"), and answers the new
   * status, which followers get too. Refused with `stale-hunk` when that diff
   * no longer reads as `diffHash`.
   */
  async moveHunk(
    id: string,
    path: string,
    from: DiffSide,
    hunk: DiffHunk,
    diffHash: string,
  ): Promise<GitStatus> {
    this.#allow(id, "stage");
    const refusal = await moveHunk(
      this.#liveWorktree(id).path,
      checkoutRelative(path),
      from,
      hunk,
      diffHash,
    );
    if (refusal === "stale") {
      throw refused("stale-hunk", () => t("refused.workspaces.staleHunk", { path }));
    }
    if (refusal === "conflicted") {
      throw refused("unresolved-conflicts", () => t("refused.workspaces.conflicted", { path }));
    }
    if (refusal === "unshown") {
      throw new WorkspaceError("invalid", () => t("refused.workspaces.wholeFile", { path }));
    }
    return this.#runtime(id).gitStatus.now();
  }

  /**
   * Commits what is staged onto the workspace branch, and answers the commit
   * and the new status, which followers get too.
   */
  async commit(id: string, message: string): Promise<CommitResult> {
    this.#allow(id, "commit");
    const worktree = this.#liveWorktree(id);
    await this.#requireCommittable(worktree.path);
    try {
      await commitStaged(worktree.path, message);
    } catch (error) {
      if (error instanceof CommandError && error.failure === "exit") {
        throw new WorkspaceError("conflict", () =>
          t("refused.workspaces.cantCommit", { why: commandOutput(error) }),
        );
      }
      throw error;
    }
    const [commit] = await recentCommits(worktree.path, worktree.baseRef, 1);
    return { commit: commit!, status: await this.#runtime(id).gitStatus.now() };
  }

  /** The commits the workspace branch reaches, newest first, at most `limit`. */
  async recentCommits(id: string, limit = defaultRecentCommits): Promise<GitCommit[]> {
    this.#allow(id, "changes");
    const worktree = this.#liveWorktree(id);
    return recentCommits(worktree.path, worktree.baseRef, limit);
  }

  /** A commit message for what is staged, from one model call that never touches a Session. */
  async draftMessage(id: string): Promise<string> {
    const row = this.#allow(id, "commit");
    const worktree = this.#liveWorktree(id);
    if (!(await hasStaged(worktree.path))) {
      throw refused("nothing-staged", () => t("refused.workspaces.stageToDraft"));
    }
    if (!this.#agent) throw new WorkspaceError("conflict", () => t("refused.workspaces.noModel"));
    const subjects = (await recentCommits(worktree.path, worktree.baseRef, 5))
      .filter((commit) => commit.onBranch)
      .map((commit) => commit.subject);
    const prompt = await draftPrompt(worktree.path, subjects);
    try {
      const reply = await this.#agent.complete({
        cwd: worktree.path,
        prompt,
        ...(row.model ? { model: row.model } : {}),
        signal: AbortSignal.timeout(draftTimeoutMs),
      });
      const message = messageFrom(reply);
      if (!message) throw new AgentCallError(() => t("refused.workspaces.modelSilent"));
      return message;
    } catch (error) {
      throw new WorkspaceError("conflict", () =>
        t("refused.workspaces.cantDraft", { why: saidBy(error) }),
      );
    }
  }

  /** Refuses a commit with nothing staged, or while a merge left files unresolved. */
  async #requireCommittable(root: string): Promise<void> {
    if (await hasUnresolved(root)) {
      throw refused("unresolved-conflicts", () => t("refused.workspaces.filesConflict"));
    }
    if (!(await hasStaged(root))) {
      throw refused("nothing-staged", () => t("refused.workspaces.stageToCommit"));
    }
  }

  /**
   * Puts the workspace's change on the base branch as one squash commit, then
   * closes the workspace. Needs a green check, or the person's words in
   * `checkOverride`.
   */
  async land(
    id: string,
    input: { route: LandingRoute; checkOverride?: string; title?: string },
  ): Promise<Workspace> {
    const row = this.#allow(id, "land");
    const source = sourceOf(row);
    if (source?.kind === "pr" && input.route === "local") {
      // Its change goes in with its PR, which a local landing would leave open.
      throw new WorkspaceError("conflict", () => t("refused.workspaces.landThroughPr"));
    }
    const worktree = this.#liveWorktree(id);
    const project = this.#projects.withRepository(row.project_id);
    // The run's row can lag its process by a moment; the abort handle can't.
    if (this.#runtimes.get(id)?.checkAbort) {
      throw refused("check-running", () => refusalMessage("land", "check-running", row.state));
    }

    this.#set(id, { state: "landing", last_error: null });
    let landing: WorkspaceLanding;
    let tip: string;
    try {
      if (!input.checkOverride) await this.#requireGreenCheck(worktree, project.checkCommand);
      const spec: LandSpec = {
        repoPath: project.path,
        worktreePath: worktree.path,
        branch: worktree.branch,
        baseBranch: worktree.baseBranch,
        startRef: worktree.baseRef,
        title: input.title ?? row.title,
        ...(source?.kind === "issue" ? { closes: source.number } : {}),
      };
      const landed =
        input.route === "local" ? await landLocally(spec) : await landByPullRequest(spec);
      tip = landed.tip;
      landing = {
        route: input.route,
        commit: landed.commit,
        title: spec.title,
        prUrl: landed.prUrl,
        checkOverride: input.checkOverride ?? null,
        at: this.#now(),
        note: landed.note && forThePerson(this.#db, landed.note),
      };
    } catch (error) {
      this.#set(id, { state: "open" });
      if (error instanceof LandingError) throw new WorkspaceError("conflict", error.say);
      throw error;
    }
    // Only a Page shows it (docs/adr/0002-new-workspace-from-a-source.md).
    if (source?.kind === "page") {
      const commit = { repoPath: project.path, hash: landing.commit, title: landing.title! };
      this.#writeResult(id, commit, row.model);
    }
    this.#set(id, { landing: JSON.stringify(landing) });
    try {
      return await this.close(id, { landedTip: tip });
    } catch {
      // Landed; the removal's error is on the workspace, and Close retries it.
      return this.#require(id);
    }
  }

  /**
   * Has Claude write what a landed workspace changed. Nobody waits for it and nothing
   * fails with it: until its words are kept there simply are none. One that landed before,
   * but couldn't close, may have the person's by now, and they stay.
   */
  #writeResult(id: string, commit: LandedCommit, model: string | null): void {
    const agent = this.#agent;
    if (!agent || this.#requireRow(id).result_by_person) return;
    const abort = new AbortController();
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(draftTimeoutMs)]);
    const isLast = () => this.#writing.get(id) === writing;
    const writing: Writing = {
      abort,
      ended: writeResult(agent, commit, { model, signal })
        .catch((error: unknown) => {
          if (isLast()) console.error(`[workspaces] the Result of workspace ${id}:`, error);
          return null;
        })
        .then((text) => {
          if (!isLast()) return;
          this.#writing.delete(id);
          this.#keepResult(id, text, { byPerson: false });
        })
        .catch((error: unknown) => console.error(`[workspaces] workspace ${id}:`, error)),
    };
    this.#writing.set(id, writing);
  }

  /** Has the person's words stand for what a landed workspace changed; empty ones for none. */
  setResult(id: string, text: string): Workspace {
    if (!this.#requireRow(id).landing) {
      throw new WorkspaceError("conflict", () => t("refused.workspaces.noResult"));
    }
    this.#stopWriting(id);
    // Emptied, there is nothing of theirs to keep: another landing may bring a new one.
    this.#keepResult(id, text || null, { byPerson: text !== "" });
    return this.#require(id);
  }

  /** Its age stays: nothing happened in the workspace. */
  #keepResult(id: string, text: string | null, { byPerson }: { byPerson: boolean }): void {
    this.#db.write((tx) =>
      tx.run(
        "UPDATE workspaces SET result = ?, result_by_person = ? WHERE id = ?",
        text,
        byPerson ? 1 : 0,
        id,
      ),
    );
    this.#publish(id);
  }

  /** Whatever comes of a Result under way isn't kept any more. */
  #stopWriting(id: string): Promise<void> | undefined {
    const writing = this.#writing.get(id);
    this.#writing.delete(id);
    writing?.abort.abort();
    return writing?.ended;
  }

  /** Ends every Result under way, for the server's shutdown: those lines show the commit's title. */
  async stopWriting(): Promise<void> {
    await Promise.all([...this.#writing.keys()].map((id) => this.#stopWriting(id)));
  }

  /** Refuses unless the latest check passed on exactly the files in the Worktree now. */
  async #requireGreenCheck(worktree: Worktree, checkCommand: string | null): Promise<void> {
    if (!checkCommand) return refuse(() => t("refused.workspaces.notGreen.noCheckCommand"));
    const check = this.#worktrees.lastRun(worktree.id, "check");
    if (!check) return refuse(() => t("refused.workspaces.notGreen.notChecked"));
    if (check.state !== "passed") return refuse(() => t("refused.workspaces.notGreen.checkFailed"));
    if (check.tree !== (await workingTreeHash(worktree.path))) {
      return refuse(() => t("refused.workspaces.notGreen.changedSince"));
    }
  }

  /** Runs the Project's check in the Worktree. Settles once it has started. */
  async runCheck(id: string): Promise<Workspace> {
    const row = this.#allow(id, "runCheck");
    const worktree = this.#liveWorktree(id);
    const project = this.#projects.withRepository(row.project_id);
    if (!project.checkCommand) {
      throw refused("no-check-command", () => t("refused.workspaces.noCheckCommand"));
    }
    const runtime = this.#runtime(id);
    if (runtime.checkAbort)
      throw refused("check-running", () => t("refused.workspaces.checkRunsAlready"));
    const abort = new AbortController();
    runtime.checkAbort = abort;
    this.#resetOutput(runtime, "check");

    const started = Promise.withResolvers<void>();
    const run = this.#worktrees
      .runCommand(worktree, project, "check", project.checkCommand, {
        signal: abort.signal,
        timeoutMs: checkTimeoutMs,
        onStart: () => {
          this.#publish(id);
          started.resolve();
        },
        onOutput: (text) => this.#addOutput(runtime, "check", text),
      })
      .catch((error: unknown) => {
        this.#addOutput(runtime, "check", `\nLoom couldn't run the check: ${String(error)}\n`);
        started.reject(error);
      })
      .finally(() => {
        runtime.checkAbort = null;
        if (this.#row(id)) this.#publish(id);
      });
    runtime.check = run.then(
      () => {},
      (error: unknown) => console.error(`[workspaces] workspace ${id}:`, error),
    );
    try {
      await started.promise;
    } catch (error) {
      throw new WorkspaceError("invalid", () =>
        t("refused.workspaces.cantCheck", { why: String(error) }),
      );
    }
    return this.#require(id);
  }

  /** Stops the check that runs now. */
  stopCheck(id: string): Workspace {
    this.#allow(id, "stopCheck");
    this.#runtimes.get(id)?.checkAbort?.abort();
    return this.#require(id);
  }

  /** Sends the failed check's output to the Session, asking for a fix. */
  async sendCheck(id: string): Promise<Session> {
    const row = this.#allow(id, "sendCheck");
    const check = this.#require(id).check!;
    return this.#sessions.send(row.session_id!, checkMessage(check));
  }

  /**
   * Stops every Session and removes the Worktree. Refuses uncommitted changes
   * unless `discard` is set; then the workspace keeps its state. A removal
   * that fails, or a landed workspace's that is refused, leaves it
   * `close-failed`, with the error; Close retries it.
   */
  async close(
    id: string,
    options: { discard?: boolean; landedTip?: string } = {},
  ): Promise<Workspace> {
    // A landing closes its own workspace, while it is still `landing`.
    if (!options.landedTip) this.#allow(id, "close");
    // A setup that runs is stopped; the workspace can't start once it is closing.
    const runtime = this.#runtimes.get(id);
    runtime?.setupAbort?.abort();
    runtime?.checkAbort?.abort();
    await runtime?.step;

    const current = this.#requireRow(id);
    if (!current.worktree_id) return this.#set(id, { state: "closed" });
    const before = current.state;
    this.#set(id, { state: "closing", last_error: null });
    // Windows can't remove a folder that is being watched.
    await this.#runtimes.get(id)?.unwatched;
    try {
      await this.#worktrees.remove(current.worktree_id, {
        ...(options.discard ? { discard: true } : {}),
        ...(options.landedTip ? { landedTip: options.landedTip } : {}),
        stopProcesses: async () => {
          await Promise.all(
            this.#sessions.forWorkspace(id).map((session) => this.#sessions.release(session.id)),
          );
        },
      });
    } catch (error) {
      const worktree = this.#worktrees.get(current.worktree_id);
      if (worktree?.state === "ready" && !options.landedTip) {
        // Refused before anything was removed: the workspace is as it was,
        // and one whose earlier removal hadn't started is as before that.
        const reopened = current.session_id ? "open" : "setup-failed";
        this.#set(id, { state: before === "close-failed" ? reopened : before });
      } else {
        this.#set(id, { state: "close-failed", last_error: this.#inWords(error) });
      }
      throw error instanceof WorktreeError
        ? new WorkspaceError(error.reason, error.say, error.refusal)
        : error;
    }
    return this.#set(id, { state: "closed", last_error: null });
  }

  /** Settles workspaces a restart cut off, once their Worktrees are recovered. */
  async recover(): Promise<void> {
    this.#putTasksBack();
    await this.#worktrees.recover();
    const busy = Object.entries(workspaceStateFacts)
      .filter(([, facts]) => facts.busy)
      .map(([state]) => state);
    try {
      for (const row of this.#db.all<WorkspaceRow>(
        `SELECT * FROM workspaces WHERE state IN (${busy.map(() => "?").join(", ")})`,
        ...busy,
      )) {
        const worktree = row.worktree_id ? this.#worktrees.get(row.worktree_id) : undefined;
        this.#set(row.id, afterRestart(row.state, worktree));
      }
    } catch (error) {
      if (!(error instanceof ReadOnlyDatabaseError)) throw error;
    }
  }

  /** Moves the Tasks of those that were closed without `#set`, as a restore does. */
  #putTasksBack(): void {
    if (this.#db.readOnly) return;
    this.#db.write((tx) => {
      const kept = tx.all<{ id: string; state: WorkspaceState }>(
        "SELECT id, state FROM workspaces WHERE moved_task IS NOT NULL",
      );
      for (const { id, state } of kept) this.#moveTask(tx, id, { state });
    });
  }

  /**
   * Makes the Worktree, then runs setup (unless the person turned it off) and
   * starts the Session. A PR's Workspace works on the PR's own branch, toward
   * the PR's base.
   */
  async #build(
    id: string,
    plan: { baseBranch?: string; existingBranch?: string; branchName?: string; runSetup: boolean },
  ): Promise<void> {
    const row = this.#requireRow(id);
    try {
      const source = sourceOf(row);
      const pr =
        source?.kind === "pr"
          ? await pullRequestBranches(
              this.#projects.withRepository(row.project_id).path,
              source.number,
            )
          : null;
      const worktree = await this.#worktrees.create({
        projectId: row.project_id,
        title: row.title,
        ...(plan.baseBranch ? { baseBranch: plan.baseBranch } : {}),
        ...(plan.existingBranch ? { existingBranch: plan.existingBranch } : {}),
        ...(plan.branchName ? { branchName: plan.branchName } : {}),
        ...(pr ? { baseBranch: pr.base, existingBranch: pr.head } : {}),
      });
      this.#set(id, { worktree_id: worktree.id });
    } catch (error) {
      this.#set(id, {
        state: "failed",
        last_error: this.#inWords(error),
      });
      return;
    }
    await this.#setupThenStart(id, plan.runSetup);
  }

  async #setupThenStart(id: string, runSetup = true): Promise<void> {
    const row = this.#requireRow(id);
    const project = this.#projects.get(row.project_id);
    if (runSetup && project?.setupCommand && row.worktree_id) {
      const runtime = this.#runtime(id);
      this.#resetOutput(runtime, "setup");
      runtime.setupAbort = new AbortController();
      this.#set(id, { state: "setting-up", last_error: null });
      let run: CommandRun | null;
      try {
        run = await this.#worktrees.runSetup(row.worktree_id, {
          signal: runtime.setupAbort.signal,
          onOutput: (text) => this.#addOutput(runtime, "setup", text),
        });
      } catch (error) {
        this.#set(id, {
          state: "setup-failed",
          last_error: forThePerson(this.#db, () =>
            t("refused.workspaces.stopped.setupCant", { why: saidBy(error) }),
          ),
        });
        return;
      } finally {
        runtime.setupAbort = null;
      }
      if (run && run.state !== "passed") {
        this.#set(id, {
          state: "setup-failed",
          last_error: forThePerson(this.#db, () => setupEnded(run)),
        });
        return;
      }
    }
    await this.#startSession(id);
  }

  async #startSession(id: string): Promise<void> {
    const row = this.#requireRow(id);
    const worktree = row.worktree_id ? this.#worktrees.get(row.worktree_id) : undefined;
    if (!worktree || worktree.state !== "ready") {
      this.#set(id, {
        state: "failed",
        last_error: forThePerson(this.#db, () => t("refused.workspaces.stopped.worktreeGone")),
      });
      return;
    }
    if (!hasFirstMessage(row) || row.session_id) {
      // No first message, or its Session started before: the person works
      // in it, or starts a thread.
      this.#set(id, { state: "open", last_error: null });
      return;
    }
    const session = this.#sessions.add({
      projectId: row.project_id,
      title: row.title,
      permissionMode: row.permission_mode,
      ...(row.model ? { model: row.model } : {}),
      ...reasoningIn(row),
      workspace: { id, cwd: worktree.path },
    });
    this.#set(id, { state: "open", session_id: session.id, last_error: null });
    // The agent's progress is the Session's to report.
    const fromPages = JSON.parse(row.prompt_from_pages ?? "{}") as FromPages;
    await this.#sessions.send(session.id, row.prompt, attachmentsOf(row), fromPages);
  }

  #resetOutput(runtime: Runtime, command: WorkspaceCommand): void {
    runtime.output[command] = "";
    runtime.stream.publish({ type: "output-reset", command });
  }

  #addOutput(runtime: Runtime, command: WorkspaceCommand, text: string): void {
    runtime.output[command] = (runtime.output[command] + text).slice(-maxLiveOutputChars);
    runtime.stream.publish({ type: "output", command, text });
  }

  /** What went wrong, in the person's words, to be kept with the Workspace. */
  #inWords(error: unknown): string {
    return forThePerson(this.#db, () => saidBy(error));
  }

  #inBackground(id: string, step: () => Promise<void>): void {
    const runtime = this.#runtime(id);
    const run = step()
      .catch((error: unknown) => {
        // Loom stopped meanwhile: the next start settles what the step left (`recover`).
        if (!this.#db.isOpen) return;
        console.error(`[workspaces] workspace ${id}:`, error);
        this.#set(id, { last_error: this.#inWords(error) });
      })
      .finally(() => {
        if (runtime.step === run) runtime.step = null;
      });
    runtime.step = run;
  }

  /** The workspace's Worktree while it exists. */
  #liveWorktree(id: string): Worktree {
    const row = this.#requireRow(id);
    const worktree = row.worktree_id ? this.#worktrees.get(row.worktree_id) : undefined;
    if (!worktree || worktree.state !== "ready") {
      throw refused("worktree-gone", () => t("refused.workspaces.noWorktree"));
    }
    return worktree;
  }

  /** Refuses `action` unless the Workspace lifecycle allows it now. */
  #allow(id: string, action: WorkspaceAction): WorkspaceRow {
    const row = this.#requireRow(id);
    const workspace = this.#toWorkspace(row);
    const session = workspaceSession(workspace, this.#sessions.forWorkspace(id));
    const answer = workspaceActions(workspace, session)[action];
    if (!answer.allowed) {
      const { reason } = answer;
      throw refused(reason, () => refusalMessage(action, reason, row.state));
    }
    return row;
  }

  #row(id: string): WorkspaceRow | undefined {
    return this.#db.get<WorkspaceRow>("SELECT * FROM workspaces WHERE id = ?", id);
  }

  #requireRow(id: string): WorkspaceRow {
    const row = this.#row(id);
    if (!row) throw new WorkspaceError("not-found", () => t("refused.workspaces.none", { id }));
    return row;
  }

  #require(id: string): Workspace {
    return this.#toWorkspace(this.#requireRow(id));
  }

  #runtime(id: string): Runtime {
    let runtime = this.#runtimes.get(id);
    if (!runtime) {
      // Until a command prints again, its stored tail stands in for its output.
      const workspace = this.get(id);
      const created: Runtime = {
        stream: new LiveStream({
          snapshot: () => ({
            workspace: this.#require(id),
            output: { ...created.output },
            sessions: this.#sessions.forWorkspace(id),
          }),
          onSubscribers: () => this.#syncWatch(id),
        }),
        output: { setup: workspace?.setup?.output ?? "", check: workspace?.check?.output ?? "" },
        setupAbort: null,
        checkAbort: null,
        check: null,
        step: null,
        watch: null,
        watchAgain: null,
        pauseMs: firstPauseMs,
        unwatched: Promise.resolve(),
        gitStatus: new GitStatusFeed({
          read: () => gitStatus(this.#liveWorktree(id).path),
          publish: (status) => created.stream.publish({ type: "git-status", status }),
        }),
      };
      runtime = created;
      this.#runtimes.set(id, runtime);
    }
    return runtime;
  }

  /** Tells followers the workspace changed, though its row didn't. */
  #publish(id: string): void {
    const workspace = this.#require(id);
    this.#runtimes.get(id)?.stream.publish({ type: "workspace", workspace });
    this.live.upserted(workspace);
  }

  /**
   * Does something to the Task a workspace was started from, in the transaction under way.
   * Whatever goes wrong there takes back that alone: it stops no start, landing or close.
   */
  #withTask(id: string, move: (tasks: SourceTasks, pageId: string) => void): void {
    const pageId = this.sourcePage(id);
    const tasks = this.#tasks?.();
    if (!tasks || pageId === null) return;
    try {
      this.#db.write(() => move(tasks, pageId));
    } catch (error) {
      console.error(`[workspaces] moving the Task of workspace ${id}:`, error);
    }
  }

  #noteMoved(tx: WriteTransaction, id: string, moved: Moved | null): void {
    const kept = moved && JSON.stringify(moved);
    tx.run("UPDATE workspaces SET moved_task = ? WHERE id = ?", kept, id);
  }

  /** Moves the Task on as its workspace has landed, or back as it ends without that. */
  #moveTask(tx: WriteTransaction, id: string, now: Partial<WorkspaceRow>): void {
    const isOver = now.state !== undefined && workspaceStateFacts[now.state].ended;
    if (!now.landing && !isOver) return;
    this.#withTask(id, (tasks, pageId) => {
      const { moved_task: moved, landing } = this.#requireRow(id);
      if (now.landing) tasks.landed(pageId, id);
      else if (moved && !landing) tasks.putBack(pageId, id, JSON.parse(moved) as Moved);
      if (moved) this.#noteMoved(tx, id, null);
    });
  }

  #set(
    id: string,
    fields: Partial<
      Pick<WorkspaceRow, "state" | "worktree_id" | "session_id" | "last_error" | "landing">
    >,
  ): Workspace {
    const entries = Object.entries(fields);
    this.#db.write((tx) => {
      tx.run(
        `UPDATE workspaces SET ${entries.map(([key]) => `${key} = ?`).join(", ")}, updated_at = ? WHERE id = ?`,
        ...entries.map(([, value]) => value as string | null),
        this.#now(),
        id,
      );
      this.#moveTask(tx, id, fields);
    });
    const workspace = this.#require(id);
    this.#runtimes.get(id)?.stream.publish({ type: "workspace", workspace });
    this.live.upserted(workspace);
    this.#syncWatch(id);
    return workspace;
  }

  /**
   * Watches the workspace's Worktree while its stream has subscribers and its
   * files may be read (the lifecycle's `changes`: open, or setup failed), and
   * stops otherwise. While setup runs, a landing merges or a close removes
   * the Worktree, nobody may read what changes, so nothing is watched and no
   * status is read: on Windows every git call is costly, and one working in
   * the Worktree keeps its folder from being removed.
   *
   * A watch that ends by itself is started again after a pause: until then
   * nothing tells what changes, and then followers read it all again.
   */
  #syncWatch(id: string): void {
    const runtime = this.#runtimes.get(id);
    if (!runtime) return;
    const row = this.#row(id);
    const worktree = row?.worktree_id ? this.#worktrees.get(row.worktree_id) : undefined;
    const wanted =
      runtime.stream.subscriberCount > 0 &&
      row !== undefined &&
      worktree?.state === "ready" &&
      workspaceActions(this.#toWorkspace(row)).changes.allowed;
    if (wanted && !runtime.watch && runtime.watchAgain === null) {
      const path = worktree.path;
      const startedAt = this.#now();
      // After the last watch of this Worktree has stopped: a watch started on
      // a folder while another still closes on it may get none of its events
      // (the platform's watch of the folder is one, and the closing one ends it).
      const watch = watchAfter(runtime.unwatched, () =>
        this.#watch(
          path,
          (changes) => {
            runtime.stream.publish({ type: "files", changes });
            runtime.gitStatus.poke();
          },
          () => runtime.gitStatus.poke(),
          () => {
            if (runtime.watch !== watch) return;
            this.#unwatch(runtime);
            const lasted = this.#now() - startedAt > longestPauseMs;
            const pauseMs = lasted ? firstPauseMs : runtime.pauseMs;
            runtime.pauseMs = Math.min(pauseMs * 2, longestPauseMs);
            runtime.watchAgain = setTimeout(() => {
              runtime.watchAgain = null;
              this.#syncWatch(id);
            }, pauseMs);
          },
        ),
      );
      runtime.watch = watch;
      // Followers read the Worktree before the watch was up: they read it again.
      void watch.ready.then(() => {
        if (runtime.watch === watch) runtime.stream.publish({ type: "watching" });
      });
    } else if (!wanted && (runtime.watch || runtime.watchAgain !== null)) {
      this.#unwatch(runtime);
    }
  }

  #unwatch(runtime: Runtime): void {
    if (runtime.watchAgain !== null) clearTimeout(runtime.watchAgain);
    runtime.watchAgain = null;
    const stopping = runtime.watch?.close();
    runtime.watch = null;
    // A status read the watch asked for is dropped, and one that runs is waited for.
    runtime.unwatched = Promise.all([runtime.unwatched, stopping, runtime.gitStatus.settle()]).then(
      () => {},
      (error: unknown) => console.error("[workspaces] stopping a watch:", error),
    );
  }

  /**
   * In a sentence, why the server can't stop now without leaving a repository
   * half way: a Workspace is being made, landed or closed, of one Project when
   * it is named. Null when it can.
   */
  cannotStop(ofProject?: string): (() => string) | null {
    for (const { state, title, projectId } of this.list()) {
      if (ofProject !== undefined && projectId !== ofProject) continue;
      if (state === "creating" || state === "landing" || state === "closing") {
        return () => t(`refused.workspaces.now.${state}`, { workspace: title });
      }
    }
    return null;
  }

  /** Stops every setup and Check that runs, and waits until that is noted. */
  async stopCommands(): Promise<void> {
    await Promise.all(
      [...this.#runtimes.values()].map(async (runtime) => {
        runtime.setupAbort?.abort();
        runtime.checkAbort?.abort();
        await Promise.all([runtime.step, runtime.check]);
      }),
    );
  }

  /**
   * Ends all that runs in a Project's Workspaces, their agents too, before
   * `forgetProject`. Refuses while one is being made, landed or closed.
   */
  async stopIn(projectId: string): Promise<void> {
    const busy = this.cannotStop(projectId);
    if (busy)
      throw new WorkspaceError("conflict", () =>
        t("refused.workspaces.tryAgainAfter", { busy: busy() }),
      );
    const workspaces = this.list().filter((workspace) => workspace.projectId === projectId);
    await Promise.all(
      workspaces.map(async ({ id }) => {
        const runtime = this.#runtimes.get(id);
        runtime?.setupAbort?.abort();
        runtime?.checkAbort?.abort();
        await Promise.all([runtime?.step, runtime?.check, this.#stopWriting(id)]);
      }),
    );
    await this.#sessions.releaseIn(projectId);
  }

  /**
   * Deletes a Project's Workspaces for good, with their chats, once `stopIn` has
   * ended what ran in them. Their Worktrees stay as they are, folder and branch,
   * and Loom still knows the paths. A Task in another Project goes back, as when
   * its Workspace is closed. Call what this returns once the transaction has worked.
   */
  forgetProject(tx: WriteTransaction, projectId: string): () => void {
    const ids = tx
      .all<{ id: string }>("SELECT id FROM workspaces WHERE project_id = ?", projectId)
      .map(({ id }) => id);
    for (const id of ids) this.#moveTask(tx, id, { state: "closed" });
    const chatsForgotten = this.#sessions.forgetProject(tx, projectId);
    this.#worktrees.forgetRuns(tx, projectId);
    tx.run("DELETE FROM workspaces WHERE project_id = ?", projectId);
    return () => {
      chatsForgotten();
      for (const id of ids) {
        const runtime = this.#runtimes.get(id);
        if (runtime) {
          this.#unwatch(runtime);
          runtime.gitStatus.close();
        }
        this.#runtimes.delete(id);
        this.live.removed(id);
      }
    };
  }

  /** Stops watching every Worktree, for the server's shutdown. */
  async stopWatching(): Promise<void> {
    for (const runtime of this.#runtimes.values()) {
      this.#unwatch(runtime);
      runtime.gitStatus.close();
    }
    await Promise.all([...this.#runtimes.values()].map((runtime) => runtime.unwatched));
  }

  #resultOf({ id, result }: WorkspaceRow): Pick<Workspace, "result"> {
    if (this.#writing.has(id)) return { result: { state: "writing" } };
    return result === null ? {} : { result: { state: "written", text: result } };
  }

  #toWorkspace(row: WorkspaceRow): Workspace {
    const worktree = row.worktree_id ? this.#worktrees.get(row.worktree_id) : undefined;
    const setup = row.worktree_id ? this.#worktrees.lastRun(row.worktree_id, "setup") : undefined;
    const check = row.worktree_id ? this.#worktrees.lastRun(row.worktree_id, "check") : undefined;
    return {
      id: row.id,
      projectId: row.project_id,
      title: row.title,
      state: row.state,
      source: sourceOf(row),
      worktree: worktree
        ? {
            path: worktree.path,
            branch: worktree.branch,
            baseBranch: worktree.baseBranch,
            branchKept: worktree.branchKept,
            notes: worktree.notes,
          }
        : null,
      sessionId: row.session_id,
      ...(hasFirstMessage(row) && !row.session_id ? { firstMessageWaits: true } : {}),
      permissionMode: row.permission_mode,
      ...(row.model ? { model: row.model } : {}),
      ...reasoningIn(row),
      setup: setup && setup.state !== "running" ? contractRun(setup) : null,
      check: check ? contractRun(check) : null,
      landing: row.landing ? (JSON.parse(row.landing) as WorkspaceLanding) : null,
      ...this.#resultOf(row),
      ...(row.moved_task === null ? {} : { putsTaskBack: true }),
      lastError: row.last_error,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}

/**
 * What a workspace a restart cut off becomes: what the lifecycle says, unless
 * its Worktree says otherwise (`workspaceStateFacts`).
 */
function afterRestart(
  state: WorkspaceState,
  worktree: Worktree | undefined,
): { state: WorkspaceState; last_error: string | null } {
  const ready = worktree?.state === "ready";
  switch (state) {
    case "closing":
      return !worktree || worktree.state === "removed"
        ? { state: "closed", last_error: null }
        : {
            state: workspaceStateFacts.closing.afterRestart,
            last_error: t("refused.workspaces.stopped.closing"),
          };
    case "landing":
      return {
        state: workspaceStateFacts.landing.afterRestart,
        last_error: t("refused.workspaces.stopped.landing"),
      };
    default:
      return ready
        ? { state: "setup-failed", last_error: t("refused.workspaces.stopped.settingUp") }
        : { state: "failed", last_error: t("refused.workspaces.stopped.making") };
  }
}

/** The Page, issue or PR the workspace was made from, if any. */
function sourceOf(row: WorkspaceRow): WorkspaceSource | null {
  return row.source ? (JSON.parse(row.source) as WorkspaceSource) : null;
}

/** Refuses a landing for want of a green check. */
function refuse(say: () => string): never {
  throw refused("check-not-green", say);
}

/** How a setup that didn't pass ended. */
function setupEnded({ state, exitCode }: CommandRun): string {
  if (state === "stopped") return t("refused.workspaces.stopped.setup");
  return exitCode === null
    ? t("refused.workspaces.stopped.setupFailed")
    : t("refused.workspaces.stopped.setupExited", { code: String(exitCode) });
}

/** A stored run as the contract shows it. */
function contractRun(run: WorktreeCommandRun): CommandRun {
  const { tree: _tree, worktreeId: _worktree, ...shown } = run;
  return shown;
}

/** What a failed check tells the agent: the command, how it ended, and the trimmed tail. */
export function checkMessage(check: CommandRun): string {
  const ended =
    check.state === "stopped"
      ? "was stopped before it finished"
      : `failed${check.exitCode === null ? "" : ` with exit code ${check.exitCode}`}`;
  // A fence longer than any run of backticks in the output.
  const longest = Math.max(2, ...[...check.output.matchAll(/`+/g)].map((match) => match[0].length));
  const fence = "`".repeat(longest + 1);
  return [
    `The Project's check \`${check.command}\` ${ended}. The end of its output:`,
    "",
    fence,
    check.output,
    fence,
    "",
    "Please fix what it reports.",
  ].join("\n");
}

/** What a failed git command said, for the person. */
function commandOutput(error: CommandError): string {
  return (
    (error.stderr || error.stdout).trim() ||
    t("refused.workspaces.exitedWith", { code: String(error.exitCode) })
  );
}

/** A watch that starts once `previous` has settled; closed before then, it never starts. */
function watchAfter(previous: Promise<void>, start: () => CheckoutWatch): CheckoutWatch {
  let closed = false;
  const started = previous.then(() => (closed ? null : start()));
  return {
    ready: started.then(
      (watch) => watch?.ready,
      () => {},
    ),
    async close() {
      closed = true;
      await (await started.catch(() => null))?.close();
    },
  };
}
