// Projects: the git repositories Loom works in. Adding one asks git for the
// repository's top level and its base branch; the list is live, so every client
// sees an add or a remove at once.

import { stat } from "node:fs/promises";
import { basename, isAbsolute, resolve } from "node:path";
import type { Project, ProjectUpdateInput } from "@loom/contract";
import type { Database } from "../db/database.ts";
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
  path: string;
  base_branch: string;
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

  async add(input: string, now = Date.now()): Promise<Project> {
    if (!isAbsolute(input)) {
      throw new ProjectError("invalid", `Give the full path to the folder, not ${input}`);
    }
    const folder = resolve(input);
    const info = await stat(folder).catch(() => null);
    if (!info?.isDirectory()) throw new ProjectError("invalid", `There's no folder at ${folder}`);

    const path = await topLevel(folder);
    const baseBranch = await detectBaseBranch(path);
    const name = basename(path);

    const project = this.#db.write((tx) => {
      const existing = tx.get<ProjectRow>(
        "SELECT * FROM projects WHERE path_key = ?",
        pathKey(path),
      );
      if (existing) {
        throw new ProjectError("conflict", `${path} is already a Project, ${existing.name}`);
      }
      const taken = new Set(tx.all<{ id: string }>("SELECT id FROM projects").map((r) => r.id));
      const id = uniqueId(slug(name), taken);
      const added: Project = {
        id,
        name,
        path,
        baseBranch,
        addedAt: now,
        setupCommand: null,
        checkCommand: null,
      };
      tx.run(
        "INSERT INTO projects (id, name, path, path_key, base_branch, added_at) VALUES (?, ?, ?, ?, ?, ?)",
        id,
        name,
        path,
        pathKey(path),
        baseBranch,
        now,
      );
      return added;
    });
    this.live.upserted(project);
    return project;
  }

  /** `update` for the person, who can name a branch the repository doesn't have. */
  async checkedUpdate(input: ProjectUpdateInput): Promise<Project> {
    const project = this.get(input.id);
    if (project && input.baseBranch !== undefined) {
      const { baseBranch } = input;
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
    throw new ProjectError("invalid", `git couldn't read ${folder}: ${firstLine(error.stderr)}`);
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
