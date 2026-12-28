// Projects: what the person works on, each with at most one git repository,
// given as the Project is made or later. Taking a repository asks git for its
// top level and its base branch; the list is live, so every client sees an add
// or a remove at once.

import { access, constants, stat } from "node:fs/promises";
import { basename, isAbsolute, resolve } from "node:path";
import {
  hasRepository,
  type Project,
  type ProjectAddInput,
  type ProjectUpdateInput,
  type ProjectWithRepository,
} from "@loom/contract";
import type { Database, WriteTransaction } from "../db/database.ts";
import { originRef } from "../git/branches.ts";
import { CommandError, runGit } from "../git/git-runner.ts";
import { LiveList } from "../live-list.ts";
import { pathKey } from "../paths.ts";
import { revParse } from "../worktrees/branch-removal.ts";

/** A request the server refuses, with a message fit to show the person. */
export class ProjectError extends Error {
  readonly reason: "invalid" | "conflict" | "not-found";

  constructor(reason: ProjectError["reason"], message: string) {
    super(message);
    this.name = "ProjectError";
    this.reason = reason;
  }
}

interface ProjectRow {
  id: string;
  name: string;
  /** Null without a repository, as is `base_branch`. */
  path: string | null;
  base_branch: string | null;
  added_at: number;
  setup_command: string | null;
  check_command: string | null;
}

const fromRow = (row: ProjectRow): Project => ({
  id: row.id,
  name: row.name,
  path: row.path,
  baseBranch: row.base_branch,
  addedAt: row.added_at,
  setupCommand: row.setup_command,
  checkCommand: row.check_command,
});

export class Projects {
  readonly #db: Database;
  readonly live: LiveList<Project>;

  constructor(db: Database) {
    this.#db = db;
    this.live = new LiveList(() => this.list());
  }

  /** Oldest first; clients order them by the `projectOrder` setting. */
  list(): Project[] {
    return this.#db.all<ProjectRow>("SELECT * FROM projects ORDER BY added_at, id").map(fromRow);
  }

  get(id: string): Project | undefined {
    const row = this.#db.get<ProjectRow>("SELECT * FROM projects WHERE id = ?", id);
    return row && fromRow(row);
  }

  /** A Project for what needs its repository. Refuses one that isn't there or has none. */
  withRepository(id: string): ProjectWithRepository {
    const project = this.get(id);
    if (!project) throw new ProjectError("not-found", `There's no Project ${id}`);
    if (!hasRepository(project)) {
      throw new ProjectError(
        "conflict",
        `${project.name} has no repository. Add one in its “…” first.`,
      );
    }
    return project;
  }

  async add(input: ProjectAddInput, now = Date.now()): Promise<Project> {
    const repository = input.path === undefined ? null : await readRepository(input.path);
    const name = input.name ?? (repository && basename(repository.path));
    if (!name) throw new ProjectError("invalid", "Give the Project a name or a folder");

    const project = this.#db.write((tx): Project => {
      if (repository) refuseTaken(tx, repository.path);
      const taken = idsIn(tx, "SELECT id FROM projects");
      // Its folder names a repository, so adding it again finds its chats. A
      // name alone says nothing of the kind: it leaves a removed Project's be.
      const id =
        input.id !== undefined && !taken.has(input.id)
          ? input.id
          : repository
            ? uniqueId(slug(basename(repository.path)), taken)
            : uniqueId(slug(name), new Set([...taken, ...idsIn(tx, idsWithWork)]));
      tx.run(
        "INSERT INTO projects (id, name, path, path_key, base_branch, added_at) VALUES (?, ?, ?, ?, ?, ?)",
        id,
        name,
        repository && repository.path,
        repository && pathKey(repository.path),
        repository && repository.baseBranch,
        now,
      );
      return fromRow(tx.get<ProjectRow>("SELECT * FROM projects WHERE id = ?", id)!);
    });
    this.live.upserted(project);
    return project;
  }

  /** Gives a Project without a repository the one that contains `path`. */
  async addRepository(id: string, path: string): Promise<Project> {
    const without = (project: Project | undefined): void => {
      if (!project) throw new ProjectError("not-found", `There's no Project ${id}`);
      if (hasRepository(project)) {
        throw new ProjectError("conflict", `${project.name} already has a repository`);
      }
    };
    without(this.get(id));
    const repository = await readRepository(path);
    const project = this.#db.write((tx) => {
      // It may have changed while git was asked.
      without(this.get(id));
      refuseTaken(tx, repository.path);
      tx.run(
        "UPDATE projects SET path = ?, path_key = ?, base_branch = ? WHERE id = ?",
        repository.path,
        pathKey(repository.path),
        repository.baseBranch,
        id,
      );
      return fromRow(tx.get<ProjectRow>("SELECT * FROM projects WHERE id = ?", id)!);
    });
    this.live.upserted(project);
    return project;
  }

  /** `update` for the person, who can name a branch the repository doesn't have. */
  async checkedUpdate(input: ProjectUpdateInput): Promise<Project> {
    if (input.baseBranch !== undefined) {
      const { baseBranch } = input;
      const project = this.withRepository(input.id);
      const known =
        (await revParse(project.path, `refs/heads/${baseBranch}`)) ??
        (await revParse(project.path, originRef(baseBranch)));
      if (!known) {
        throw new ProjectError("invalid", `${project.name} has no branch \`${baseBranch}\``);
      }
    }
    return this.update(input);
  }

  /** Changes the fields given; a field left out keeps its value. */
  update(input: ProjectUpdateInput): Project {
    const project = this.#db.write((tx) => {
      const row = tx.get<ProjectRow>("SELECT * FROM projects WHERE id = ?", input.id);
      if (!row) throw new ProjectError("not-found", `There's no Project ${input.id}`);
      const next: ProjectRow = {
        ...row,
        name: input.name ?? row.name,
        base_branch: input.baseBranch ?? row.base_branch,
        setup_command: input.setupCommand === undefined ? row.setup_command : input.setupCommand,
        check_command: input.checkCommand === undefined ? row.check_command : input.checkCommand,
      };
      tx.run(
        "UPDATE projects SET name = ?, base_branch = ?, setup_command = ?, check_command = ? WHERE id = ?",
        next.name,
        next.base_branch,
        next.setup_command,
        next.check_command,
        input.id,
      );
      return fromRow(next);
    });
    this.live.upserted(project);
    return project;
  }

  remove(id: string): void {
    const removed = this.#db.write((tx) => {
      if (!tx.get("SELECT 1 FROM projects WHERE id = ?", id)) return false;
      tx.run("DELETE FROM projects WHERE id = ?", id);
      return true;
    });
    if (!removed) throw new ProjectError("not-found", `There's no Project ${id}`);
    this.live.removed(id);
  }
}

/** The ids chats, Workspaces and Pages name, those of removed Projects among them. */
const idsWithWork =
  "SELECT project_id AS id FROM sessions UNION SELECT project_id AS id FROM workspaces UNION SELECT project_id AS id FROM pages";

function idsIn(tx: WriteTransaction, sql: string): Set<string> {
  return new Set(tx.all<{ id: string }>(sql).map(({ id }) => id));
}

/** Refuses a repository another Project has. */
function refuseTaken(tx: WriteTransaction, path: string): void {
  const holder = tx.get<{ name: string }>(
    "SELECT name FROM projects WHERE path_key = ?",
    pathKey(path),
  );
  if (holder) {
    throw new ProjectError("conflict", `${path} is already in Loom, as the Project ${holder.name}`);
  }
}

/** The repository that contains the folder the person named, or a ProjectError saying why there is none. */
async function readRepository(input: string): Promise<{ path: string; baseBranch: string }> {
  if (!isAbsolute(input)) {
    throw new ProjectError("invalid", `Give the full path to the folder, not ${input}`);
  }
  const folder = resolve(input);
  try {
    if (!(await stat(folder)).isDirectory()) {
      throw new ProjectError("invalid", `${folder} is a file, not a folder`);
    }
    await access(folder, constants.R_OK | constants.X_OK);
  } catch (error) {
    if (error instanceof ProjectError) throw error;
    const { code } = error as NodeJS.ErrnoException;
    throw new ProjectError(
      "invalid",
      code === "ENOENT" || code === "ENOTDIR"
        ? `There's no folder at ${folder}`
        : code === "EACCES" || code === "EPERM"
          ? `Loom can't read ${folder}: your account isn't allowed to open it`
          : `Loom can't read ${folder}: ${(error as Error).message}`,
    );
  }
  const path = await topLevel(folder);
  return { path, baseBranch: await detectBaseBranch(path) };
}

/** The repository's top-level folder, or a ProjectError saying why there is none. */
async function topLevel(folder: string): Promise<string> {
  try {
    const { stdout } = await runGit(["rev-parse", "--show-toplevel"], {
      cwd: folder,
      kind: "read",
    });
    // git writes forward slashes on Windows too.
    return resolve(stdout.trim());
  } catch (error) {
    if (!(error instanceof CommandError)) throw error;
    if (error.failure === "spawn") {
      throw new ProjectError("invalid", "Loom couldn't run git. Is it installed and on the PATH?");
    }
    if (/not a git repository/i.test(error.stderr)) {
      throw new ProjectError("invalid", `${folder} isn't inside a git repository`);
    }
    if (/dubious ownership/i.test(error.stderr)) {
      throw new ProjectError(
        "invalid",
        `Another account on this computer owns ${folder}, so git won't open it. To allow it, add the folder to git's safe.directory setting`,
      );
    }
    throw new ProjectError(
      "invalid",
      `Loom can't read the repository at ${folder}. git says: ${firstLine(error.stderr)}`,
    );
  }
}

/**
 * Where work lands: the default branch of `origin` when the clone knows it,
 * else the branch checked out now, else `main`.
 */
async function detectBaseBranch(path: string): Promise<string> {
  const ref = async (args: string[]) =>
    runGit(args, { cwd: path, kind: "read" }).then(
      ({ stdout }) => stdout.trim() || null,
      () => null,
    );
  const remoteHead = await ref(["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]);
  if (remoteHead?.startsWith("origin/")) return remoteHead.slice("origin/".length);
  return (await ref(["symbolic-ref", "--quiet", "--short", "HEAD"])) ?? "main";
}

function slug(name: string): string {
  const base = name
    .normalize("NFKD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "");
  return base || "project";
}

function uniqueId(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

function firstLine(text: string): string {
  return text.trim().split("\n")[0] ?? "";
}
