// Worktrees: one git worktree per workspace, on its own branch, under one root
// outside every Project.
//
// - A path is handed out once, ever: every row stays, and removal only marks
//   it `removed`.
// - Creating adds the worktree from the base branch and copies what
//   `.worktreeinclude` lists. Setup is a separate step, so the caller can
//   show its output and start the first Session after it.
// - Removing never loses work. It refuses uncommitted changes unless the
//   person chose to discard them, and keeps a branch whose work isn't in the
//   base branch.
// - After a restart, `recover()` rolls back creates and finishes removals that
//   were cut off.

import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import {
  hasRepository,
  slugFrom,
  type ProjectWithRepository,
  type WorkspaceRefusal,
} from "@loom/contract";
import { inFigures, t } from "@loom/language";
import { OutputCollector } from "../commands/output-tail.ts";
import { runShellCommand } from "../commands/shell-command.ts";
import type { Database, WriteTransaction } from "../db/database.ts";
import { checkouts, fetchBranch, hasOrigin, originRef } from "../git/branches.ts";
import { CommandError, runGit, runGitIn, type CallKind } from "../git/git-runner.ts";
import { isInsideOrSame, pathKey } from "../paths.ts";
import type { Projects } from "../projects/projects.ts";
import { removeBranchIfLanded, revParse } from "./branch-removal.ts";
import { removeTree } from "./remove-tree.ts";
import { copyIncludes } from "./worktree-include.ts";
import { forThePerson } from "../settings/for-the-person.ts";
import { saidBy, SpokenError } from "../settings/spoken-error.ts";

export type WorktreeState = "creating" | "ready" | "removing" | "removed";

export interface Worktree {
  id: string;
  projectId: string;
  path: string;
  /** `<prefix>/<slug>` for a branch Loom made; the person's own keeps its name. */
  branch: string;
  baseBranch: string;
  /**
   * The ref the Worktree started from: origin's copy of the base branch
   * (`refs/remotes/origin/<base>`) when origin has one, else the local branch.
   * The Workspace's own change is measured from where its branch forked from it.
   */
  baseRef: string;
  /** The commit the Worktree started from. */
  baseCommit: string;
  /** Whether Loom made the branch; one the person had before is never deleted. */
  ownsBranch: boolean;
  state: WorktreeState;
  /** Set by removal: whether the branch held work that isn't in the base branch. */
  branchKept: boolean | null;
  /** Lines about the create, such as the files `.worktreeinclude` copied. */
  notes: string[];
  /** Why the last create or removal failed. */
  lastError: string | null;
  createdAt: number;
  removedAt: number | null;
}

export type CommandRunKind = "setup" | "check";
export type CommandRunState = "running" | "passed" | "failed" | "stopped";

export interface CommandRun {
  id: string;
  worktreeId: string;
  kind: CommandRunKind;
  command: string;
  state: CommandRunState;
  exitCode: number | null;
  /** The trimmed tail of the output (commands/output-tail.ts). */
  output: string;
  startedAt: number;
  endedAt: number | null;
  /** For a check: the git tree of the Worktree's files when it started. */
  tree: string | null;
}

/** A request the server refuses, with a message fit to show the person. */
export class WorktreeError extends SpokenError {
  readonly reason: "invalid" | "not-found" | "conflict";
  /** Why a Workspace's request is refused, when a client acts on it. */
  readonly refusal: WorkspaceRefusal | undefined;

  constructor(reason: WorktreeError["reason"], say: () => string, refusal?: WorkspaceRefusal) {
    super(say);
    this.name = "WorktreeError";
    this.reason = reason;
    this.refusal = refusal;
  }
}

/** `<home>/loom/worktrees`: short, so deep paths stay under Windows' limit. */
export function defaultWorktreeRoot(): string {
  return join(homedir(), "loom", "worktrees");
}

export interface WorktreesOptions {
  db: Database;
  projects: Projects;
  /** The root new Worktrees go under, read at each create. */
  root: () => string;
  /**
   * What goes before the slug of a branch Loom makes, `<prefix>/<slug>`, for
   * the Project; null for the slug alone. None when absent.
   */
  branchPrefix?: (project: ProjectWithRepository) => Promise<string | null>;
  now?: () => number;
}

export interface RemoveOptions {
  /** The person chose "Discard changes": uncommitted work is thrown away. */
  discard?: boolean;
  /** Ends every process working in the Worktree, before its folder goes. */
  stopProcesses?: () => Promise<void>;
  /** The branch tip that landed on the base branch: the branch goes if it still points there. */
  landedTip?: string;
}

interface WorktreeRow {
  id: string;
  project_id: string;
  path: string;
  branch: string;
  base_branch: string;
  base_ref: string | null;
  base_commit: string;
  owns_branch: number;
  state: WorktreeState;
  branch_kept: number | null;
  notes: string;
  last_error: string | null;
  created_at: number;
  removed_at: number | null;
}

const fromRow = (row: WorktreeRow): Worktree => ({
  id: row.id,
  projectId: row.project_id,
  path: row.path,
  branch: row.branch,
  baseBranch: row.base_branch,
  baseRef: row.base_ref ?? `refs/heads/${row.base_branch}`,
  baseCommit: row.base_commit,
  ownsBranch: row.owns_branch !== 0,
  state: row.state,
  branchKept: row.branch_kept === null ? null : row.branch_kept === 1,
  notes: JSON.parse(row.notes) as string[],
  lastError: row.last_error,
  createdAt: row.created_at,
  removedAt: row.removed_at,
});

interface CommandRunRow {
  id: string;
  worktree_id: string;
  kind: CommandRunKind;
  command: string;
  state: CommandRunState;
  exit_code: number | null;
  output: string;
  started_at: number;
  ended_at: number | null;
  tree: string | null;
}

const runFromRow = (row: CommandRunRow): CommandRun => ({
  id: row.id,
  worktreeId: row.worktree_id,
  kind: row.kind,
  command: row.command,
  state: row.state,
  exitCode: row.exit_code,
  output: row.output,
  startedAt: row.started_at,
  endedAt: row.ended_at,
  tree: row.tree,
});

/** Whether `branch` exists here, or on origin as last fetched: a later push or PR would collide. */
async function branchTaken(repoPath: string, branch: string): Promise<boolean> {
  return (
    (await revParse(repoPath, `refs/heads/${branch}`)) !== null ||
    (await revParse(repoPath, originRef(branch))) !== null
  );
}

/** Long paths on Windows, per call, without touching the person's config. */
function git(cwd: string, args: string[], kind: CallKind = "read") {
  return runGitIn(cwd, args, { kind });
}

export class Worktrees {
  readonly #db: Database;
  readonly #projects: Projects;
  readonly #root: () => string;
  readonly #branchPrefix: (project: ProjectWithRepository) => Promise<string | null>;
  readonly #now: () => number;
  readonly #busy = new Set<string>();
  readonly #listeners = new Set<(worktree: Worktree) => void>();

  constructor(options: WorktreesOptions) {
    this.#db = options.db;
    this.#projects = options.projects;
    this.#root = options.root;
    this.#branchPrefix = options.branchPrefix ?? (async () => null);
    this.#now = options.now ?? Date.now;
  }

  /** Calls `listener` with every Worktree whose row changes. Returns an unsubscribe. */
  onChange(listener: (worktree: Worktree) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  get(id: string): Worktree | undefined {
    const row = this.#db.get<WorktreeRow>("SELECT * FROM worktrees WHERE id = ?", id);
    return row && fromRow(row);
  }

  /** Oldest first. */
  list(projectId?: string): Worktree[] {
    const rows =
      projectId === undefined
        ? this.#db.all<WorktreeRow>("SELECT * FROM worktrees ORDER BY created_at, id")
        : this.#db.all<WorktreeRow>(
            "SELECT * FROM worktrees WHERE project_id = ? ORDER BY created_at, id",
            projectId,
          );
    return rows.map(fromRow);
  }

  /**
   * Refuses what `create` would refuse, before anything is made: a base branch
   * that is nowhere, a new branch name that is invalid or taken, or a branch of
   * the person's that doesn't exist or is checked out already.
   */
  async check(input: {
    projectId: string;
    baseBranch?: string;
    branchName?: string;
    existingBranch?: string;
  }): Promise<void> {
    const project = this.#projects.withRepository(input.projectId);
    this.#checkedRoot(project);
    const base = input.baseBranch ?? project.baseBranch;
    const known =
      (await revParse(project.path, `refs/heads/${base}`)) ??
      (await revParse(project.path, originRef(base)));
    if (!known) {
      throw new WorktreeError("invalid", () =>
        t("refused.worktrees.noBase", { project: project.name, branch: base }),
      );
    }
    if (input.branchName !== undefined) await this.#requireFreeBranch(project, input.branchName);
    if (input.existingBranch !== undefined) {
      await this.#existingBranch(project, input.existingBranch);
    }
  }

  /** The latest run of a kind in a Worktree. */
  lastRun(worktreeId: string, kind: CommandRunKind): CommandRun | undefined {
    const row = this.#db.get<CommandRunRow>(
      "SELECT * FROM command_runs WHERE worktree_id = ? AND kind = ? ORDER BY started_at DESC, rowid DESC LIMIT 1",
      worktreeId,
      kind,
    );
    return row && runFromRow(row);
  }

  /**
   * Adds a Worktree for a workspace called `title`, ready for setup. It starts
   * from `baseBranch` (the Project's when absent), as origin has it once
   * fetched; from the local branch when origin has no copy.
   */
  async create(input: {
    projectId: string;
    title: string;
    baseBranch?: string;
    /** A new branch with exactly this name, instead of `<prefix>/<slug>`. */
    branchName?: string;
    /**
     * A branch the person has, here or on origin, checked out as it is
     * instead of a new one. Loom never deletes it.
     */
    existingBranch?: string;
  }): Promise<Worktree> {
    const project = this.#projects.withRepository(input.projectId);
    const root = this.#checkedRoot(project);
    const baseBranch = input.baseBranch ?? project.baseBranch;
    if (input.branchName !== undefined) await this.#requireFreeBranch(project, input.branchName);
    const notes: (() => string)[] = [];
    const existing =
      input.existingBranch === undefined
        ? null
        : await this.#existingBranch(project, input.existingBranch);
    const start = await this.#startPoint(project, baseBranch, notes);

    const reserved = await this.#reserve(project, root, slugFrom(input.title), {
      baseBranch,
      ...start,
      ...(input.branchName === undefined ? {} : { branch: input.branchName }),
      ...(existing ? { branch: existing.branch, baseCommit: existing.tip, ownsBranch: false } : {}),
    });
    try {
      await mkdir(join(root, project.id), { recursive: true });
      const add = !existing
        ? ["-b", reserved.branch, "--no-track", reserved.path, start.baseCommit]
        : existing.local
          ? [reserved.path, reserved.branch]
          : [
              "--track",
              "-b",
              reserved.branch,
              reserved.path,
              `refs/remotes/origin/${reserved.branch}`,
            ];
      await git(project.path, ["worktree", "add", ...add], "write");
      notes.push(
        ...(await copyIncludes(project.path, reserved.path).catch((error: unknown) => [
          () => t("refused.worktrees.includesUnread", { why: (error as Error).message }),
        ])),
      );
      return this.#update(reserved.id, {
        state: "ready",
        notes: JSON.stringify(forThePerson(this.#db, () => notes.map((note) => note()))),
      });
    } catch (error) {
      await this.#rollBack(this.get(reserved.id)!, project);
      const message =
        error instanceof CommandError ? error.stderr.trim() || error.message : String(error);
      this.#update(reserved.id, {
        state: "removed",
        last_error: message,
        removed_at: this.#now(),
        branch_kept: 0,
      });
      throw new WorktreeError("invalid", () => t("refused.worktrees.cantCreate", { why: message }));
    }
  }

  /**
   * Runs the Project's setup command in the Worktree, if it has one. Output
   * goes to `onOutput` as it arrives; the trimmed tail is stored.
   */
  async runSetup(
    worktreeId: string,
    options: { onOutput?: (text: string) => void; signal?: AbortSignal } = {},
  ): Promise<CommandRun | null> {
    const worktree = this.#ready(worktreeId);
    const project = this.#projects.withRepository(worktree.projectId);
    if (!project.setupCommand) return null;
    return this.runCommand(worktree, project, "setup", project.setupCommand, options);
  }

  /** Runs `command` in the Worktree and stores the run. */
  async runCommand(
    worktree: Worktree,
    project: ProjectWithRepository,
    kind: CommandRunKind,
    command: string,
    options: {
      onOutput?: (text: string) => void;
      signal?: AbortSignal;
      timeoutMs?: number;
      /** Called once the run is recorded, before the command starts. */
      onStart?: (run: CommandRun) => void;
    } = {},
  ): Promise<CommandRun> {
    const id = randomUUID();
    const startedAt = this.#now();
    const tree = kind === "check" ? await workingTreeHash(worktree.path) : null;
    this.#db.write((tx) =>
      tx.run(
        "INSERT INTO command_runs (id, worktree_id, kind, command, state, output, started_at, tree) VALUES (?, ?, ?, ?, 'running', '', ?, ?)",
        id,
        worktree.id,
        kind,
        command,
        startedAt,
        tree,
      ),
    );
    options.onStart?.(this.#run(id));
    const output = new OutputCollector();
    const gitDir = (await git(worktree.path, ["rev-parse", "--absolute-git-dir"])).stdout.trim();
    const outcome = await runShellCommand({
      command,
      cwd: worktree.path,
      scriptDir: join(gitDir, "loom"),
      name: kind,
      env: {
        LOOM_WORKTREE_PATH: worktree.path,
        LOOM_PROJECT_PATH: project.path,
        LOOM_BRANCH: worktree.branch,
      },
      onOutput: (text) => {
        output.push(text);
        options.onOutput?.(text);
      },
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    });
    if (outcome.kind === "spawn-failed")
      output.push(`\nLoom couldn't start the shell: ${outcome.message}\n`);
    if (outcome.kind === "stopped" && outcome.why === "timeout")
      output.push("\nStopped: it ran too long.\n");
    const state: CommandRunState =
      outcome.kind === "stopped"
        ? "stopped"
        : outcome.kind === "exited" && outcome.exitCode === 0
          ? "passed"
          : "failed";
    const exitCode = outcome.kind === "exited" ? outcome.exitCode : null;
    const endedAt = this.#now();
    const trimmed = output.trimmed();
    this.#db.write((tx) =>
      tx.run(
        "UPDATE command_runs SET state = ?, exit_code = ?, output = ?, ended_at = ? WHERE id = ?",
        state,
        exitCode,
        trimmed,
        endedAt,
        id,
      ),
    );
    return this.#run(id);
  }

  #run(id: string): CommandRun {
    return runFromRow(this.#db.get<CommandRunRow>("SELECT * FROM command_runs WHERE id = ?", id)!);
  }

  /** Uncommitted changes in the Worktree, as `git status` paths. */
  async uncommittedChanges(worktreeId: string): Promise<string[]> {
    const worktree = this.#require(worktreeId);
    if (!existsSync(worktree.path)) return [];
    const { stdout } = await git(worktree.path, [
      "status",
      "--porcelain=v1",
      "-z",
      "--untracked-files=all",
    ]);
    return stdout
      .split("\0")
      .filter(Boolean)
      .filter((entry) => /^.. /.test(entry))
      .map((entry) => entry.slice(3));
  }

  /**
   * Removes the Worktree's folder, and its branch if the branch's work is in
   * the base branch. Refuses uncommitted changes unless `discard` is set.
   * A removal that fails stays `removing`; calling again retries it.
   */
  async remove(worktreeId: string, options: RemoveOptions = {}): Promise<Worktree> {
    const worktree = this.#require(worktreeId);
    if (worktree.state === "removed") return worktree;
    if (worktree.state === "creating") {
      throw new WorktreeError("conflict", () => t("refused.worktrees.beingCreated"));
    }
    if (this.#busy.has(worktreeId)) {
      throw new WorktreeError("conflict", () => t("refused.worktrees.beingRemoved"));
    }
    this.#busy.add(worktreeId);
    try {
      if (worktree.state === "ready") {
        const changes = await this.uncommittedChanges(worktreeId);
        if (changes.length > 0 && !options.discard) {
          const shown = changes.slice(0, 5).join(", ");
          const files = () =>
            changes.length > 5
              ? t("refused.worktrees.andMore", {
                  files: shown,
                  number: inFigures(changes.length - 5),
                })
              : shown;
          throw new WorktreeError(
            "conflict",
            () => t("refused.worktrees.uncommitted", { files: files() }),
            "uncommitted-changes",
          );
        }
        this.#update(worktreeId, { state: "removing", last_error: null });
      }
      await options.stopProcesses?.();
      return await this.#finishRemoval(
        this.#require(worktreeId),
        options.discard ?? false,
        options.landedTip,
      );
    } finally {
      this.#busy.delete(worktreeId);
    }
  }

  /** Deletes what the commands in a Project's Worktrees printed. */
  forgetRuns(tx: WriteTransaction, projectId: string): void {
    tx.run(
      "DELETE FROM command_runs WHERE worktree_id IN (SELECT id FROM worktrees WHERE project_id = ?)",
      projectId,
    );
  }

  /** Rolls back creates and finishes removals that a restart cut off. */
  async recover(): Promise<void> {
    // A command that ran when Loom stopped was stopped with it.
    this.#db.write((tx) =>
      tx.run(
        "UPDATE command_runs SET state = 'stopped', ended_at = ? WHERE state = 'running'",
        this.#now(),
      ),
    );
    for (const worktree of this.list()) {
      try {
        if (worktree.state === "creating") {
          const project = this.#projects.get(worktree.projectId);
          if (project && hasRepository(project)) await this.#rollBack(worktree, project);
          this.#update(worktree.id, {
            state: "removed",
            last_error: forThePerson(this.#db, () => t("refused.worktrees.stoppedCreating")),
            removed_at: this.#now(),
            branch_kept: 0,
          });
        } else if (worktree.state === "removing") {
          await this.#finishRemoval(worktree, true);
        }
      } catch (error) {
        console.error(`[worktrees] couldn't recover ${worktree.path}:`, error);
      }
    }
  }

  async #finishRemoval(worktree: Worktree, force: boolean, landedTip?: string): Promise<Worktree> {
    const project = this.#projects.withRepository(worktree.projectId);
    try {
      if (existsSync(worktree.path)) {
        const args = ["worktree", "remove", ...(force ? ["--force"] : []), worktree.path];
        await git(project.path, args, "write").catch(async () => {
          // A held file stops git part way; finish the folder ourselves.
          await removeTree(worktree.path);
        });
        if (existsSync(worktree.path)) await removeTree(worktree.path);
      }
      await git(project.path, ["worktree", "prune"], "write");
    } catch (error) {
      const say = () => saidBy(error);
      this.#update(worktree.id, { last_error: forThePerson(this.#db, say) });
      throw new WorktreeError("conflict", say);
    }
    if (!worktree.ownsBranch) {
      return this.#update(worktree.id, {
        state: "removed",
        branch_kept: 1,
        last_error: null,
        removed_at: this.#now(),
      });
    }
    const landedDeleted =
      landedTip !== undefined &&
      (await runGit(["update-ref", "-d", `refs/heads/${worktree.branch}`, landedTip], {
        cwd: project.path,
        kind: "write",
      }).then(
        () => true,
        () => false,
      ));
    const fate = landedDeleted
      ? { kind: "deleted" as const }
      : await removeBranchIfLanded(project.path, worktree.branch, worktree.baseBranch);
    return this.#update(worktree.id, {
      state: "removed",
      branch_kept: fate.kind === "kept" ? 1 : 0,
      last_error: null,
      removed_at: this.#now(),
    });
  }

  /** Undoes a create that did no work: the folder, git's record, the new branch. */
  async #rollBack(worktree: Worktree, project: ProjectWithRepository): Promise<void> {
    if (existsSync(worktree.path)) await removeTree(worktree.path).catch(() => {});
    await git(project.path, ["worktree", "prune"], "write").catch(() => {});
    if (!worktree.ownsBranch) return;
    // Only while the branch still points where it started: then it holds no work.
    await runGit(["update-ref", "-d", `refs/heads/${worktree.branch}`, worktree.baseCommit], {
      cwd: project.path,
      kind: "write",
    }).catch(() => {});
  }

  /**
   * Where a Worktree on `branch` starts: origin's copy, fetched now, or the
   * local branch when origin has none. A fetch that fails leaves a note.
   */
  async #startPoint(
    project: ProjectWithRepository,
    branch: string,
    notes: (() => string)[],
  ): Promise<{ baseRef: string; baseCommit: string }> {
    const remote = originRef(branch);
    if (await hasOrigin(project.path)) {
      try {
        await fetchBranch(project.path, branch);
      } catch (error) {
        const said = error instanceof CommandError ? error.stderr.trim() : String(error);
        if (!/couldn't find remote ref/i.test(said) && (await revParse(project.path, remote))) {
          notes.push(() =>
            t("refused.worktrees.oldBase", { branch, why: said.split("\n").at(-1)! }),
          );
        }
      }
      const fetched = await revParse(project.path, remote);
      if (fetched) return { baseRef: remote, baseCommit: fetched };
    }
    const local = `refs/heads/${branch}`;
    const commit = await revParse(project.path, local);
    if (!commit) {
      throw new WorktreeError("invalid", () =>
        t("refused.worktrees.noBase", { project: project.name, branch }),
      );
    }
    return { baseRef: local, baseCommit: commit };
  }

  /**
   * The person's branch to check out: local, or else origin's, fetched now.
   * Refused where it is checked out already, since git checks a branch out
   * in one place only.
   */
  async #existingBranch(
    project: ProjectWithRepository,
    branch: string,
  ): Promise<{ branch: string; tip: string; local: boolean }> {
    const path = (await checkouts(project.path)).get(branch);
    if (path) {
      throw new WorktreeError(
        "conflict",
        pathKey(path) === pathKey(resolve(project.path))
          ? () => t("refused.worktrees.checkedOutMain", { branch })
          : this.list(project.id).some((worktree) => pathKey(worktree.path) === pathKey(path))
            ? () => t("refused.worktrees.checkedOutWorkspace", { branch })
            : () => t("refused.worktrees.checkedOutAt", { branch, path }),
      );
    }
    const local = await revParse(project.path, `refs/heads/${branch}`);
    if (local) return { branch, tip: local, local: true };
    if (await hasOrigin(project.path)) await fetchBranch(project.path, branch).catch(() => {});
    const tip = await revParse(project.path, originRef(branch));
    if (!tip)
      throw new WorktreeError("not-found", () => t("refused.worktrees.noBranch", { branch }));
    return { branch, tip, local: false };
  }

  /** Refuses a branch name git won't take, or one taken here or on origin. */
  async #requireFreeBranch(project: ProjectWithRepository, branch: string): Promise<void> {
    try {
      await git(project.path, ["check-ref-format", "--branch", branch]);
    } catch {
      throw new WorktreeError("invalid", () => t("refused.worktrees.badBranch", { branch }));
    }
    if (await branchTaken(project.path, branch)) {
      throw new WorktreeError("conflict", () => t("refused.worktrees.branchTaken", { branch }));
    }
  }

  /** Finds a free slug and records its path, so no other create can take it. */
  async #reserve(
    project: ProjectWithRepository,
    root: string,
    base: string,
    start: {
      baseBranch: string;
      baseRef: string;
      baseCommit: string;
      /** The branch's own name: only the folder's name is then sought. */
      branch?: string;
      /** False for a branch the person had before. */
      ownsBranch?: boolean;
    },
  ): Promise<Worktree> {
    const listed = await this.#gitWorktreePaths(project.path);
    const prefix = start.branch === undefined ? await this.#branchPrefix(project) : null;
    for (let n = 1; n < 10_000; n += 1) {
      const slug = n === 1 ? base : `${base}-${n}`;
      const path = resolve(root, project.id, slug);
      const branch = start.branch ?? (prefix ? `${prefix}/${slug}` : slug);
      if (existsSync(path) || listed.has(pathKey(path))) continue;
      if (start.branch === undefined && (await branchTaken(project.path, branch))) continue;
      const row: WorktreeRow = {
        id: randomUUID(),
        project_id: project.id,
        path,
        branch,
        base_branch: start.baseBranch,
        base_ref: start.baseRef,
        base_commit: start.baseCommit,
        owns_branch: start.ownsBranch === false ? 0 : 1,
        state: "creating",
        branch_kept: null,
        notes: "[]",
        last_error: null,
        created_at: this.#now(),
        removed_at: null,
      };
      const inserted = this.#db.write((tx) => {
        if (tx.get("SELECT 1 FROM worktrees WHERE path_key = ?", pathKey(path))) return false;
        tx.run(
          "INSERT INTO worktrees (id, project_id, path, path_key, branch, base_branch, base_ref, base_commit, owns_branch, state, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          row.id,
          row.project_id,
          row.path,
          pathKey(path),
          row.branch,
          row.base_branch,
          row.base_ref,
          row.base_commit,
          row.owns_branch,
          row.state,
          row.notes,
          row.created_at,
        );
        return true;
      });
      if (inserted) {
        const worktree = fromRow(row);
        this.#emit(worktree);
        return worktree;
      }
    }
    throw new WorktreeError("conflict", () => t("refused.worktrees.namesTaken", { name: base }));
  }

  async #gitWorktreePaths(repoPath: string): Promise<Set<string>> {
    const { stdout } = await git(repoPath, ["worktree", "list", "--porcelain", "-z"]);
    return new Set(
      stdout
        .split("\0")
        .filter((line) => line.startsWith("worktree "))
        .map((line) => pathKey(resolve(line.slice("worktree ".length)))),
    );
  }

  #checkedRoot(project: ProjectWithRepository): string {
    const root = this.#root();
    if (!isAbsolute(root)) {
      throw new WorktreeError("invalid", () =>
        t("refused.worktrees.rootNotAPath", { given: root }),
      );
    }
    if (isInsideOrSame(project.path, root)) {
      throw new WorktreeError("invalid", () =>
        t("refused.worktrees.rootInProject", { root, project: project.name }),
      );
    }
    if (isInsideOrSame(root, project.path)) {
      throw new WorktreeError("invalid", () =>
        t("refused.worktrees.projectInRoot", { root, project: project.name }),
      );
    }
    return resolve(root);
  }

  #require(id: string): Worktree {
    const worktree = this.get(id);
    if (!worktree) throw new WorktreeError("not-found", () => t("refused.worktrees.none", { id }));
    return worktree;
  }

  #ready(id: string): Worktree {
    const worktree = this.#require(id);
    if (worktree.state !== "ready") {
      const { state } = worktree;
      throw new WorktreeError("conflict", () => t(`refused.worktrees.is.${state}`));
    }
    return worktree;
  }

  #update(id: string, fields: Partial<WorktreeRow>): Worktree {
    const entries = Object.entries(fields);
    const worktree = this.#db.write((tx) => {
      tx.run(
        `UPDATE worktrees SET ${entries.map(([key]) => `${key} = ?`).join(", ")} WHERE id = ?`,
        ...entries.map(([, value]) => value as string | number | null),
        id,
      );
      return fromRow(tx.get<WorktreeRow>("SELECT * FROM worktrees WHERE id = ?", id)!);
    });
    this.#emit(worktree);
    return worktree;
  }

  #emit(worktree: Worktree): void {
    for (const listener of this.#listeners) listener(worktree);
  }
}

/**
 * The git tree of the files in a Worktree, committed or not, as `git add -A`
 * would stage them. Built in a scratch index, so the Worktree's own index and
 * files are untouched.
 */
export async function workingTreeHash(worktreePath: string): Promise<string> {
  const gitDir = (await git(worktreePath, ["rev-parse", "--absolute-git-dir"])).stdout.trim();
  await mkdir(join(gitDir, "loom"), { recursive: true });
  const index = join(gitDir, "loom", `tree-${randomUUID()}.index`);
  const scratch = (args: string[]) =>
    runGitIn(worktreePath, args, {
      kind: "write",
      env: { GIT_INDEX_FILE: index },
    });
  try {
    await scratch(["read-tree", "HEAD"]);
    await scratch(["add", "-A"]);
    return (await scratch(["write-tree"])).stdout.trim();
  } finally {
    await rm(index, { force: true });
  }
}
