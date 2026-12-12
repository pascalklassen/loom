// A checkout's files (plan phase 8, the Files panel): a Workspace's Worktree
// or a Project's main checkout. The tree is what git sees, tracked or not,
// without what it ignores; a file is read only when its real path, links
// followed, stays inside the checkout.

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, normalize, sep } from "node:path";
import { maxReadBytes, type CheckoutRef, type FileContent, type FileTree } from "@loom/contract";
import { runGit } from "../git/git-runner.ts";
import { isInsideOrSame } from "../paths.ts";
import { ProjectError, type Projects } from "../projects/projects.ts";
import { WorkspaceError, type Workspaces } from "../workspaces/workspaces.ts";

const longPaths = process.platform === "win32" ? ["-c", "core.longpaths=true"] : [];
const git = (cwd: string, args: string[]) => runGit([...longPaths, ...args], { cwd, kind: "read" });

/** How many leading bytes decide whether a file is binary: a NUL among them makes it so. */
const sniffBytes = 8000;

export interface CheckoutFilesOptions {
  projects: Pick<Projects, "get">;
  workspaces: Pick<Workspaces, "worktreePath">;
}

export class CheckoutFiles {
  readonly #projects: CheckoutFilesOptions["projects"];
  readonly #workspaces: CheckoutFilesOptions["workspaces"];

  constructor(options: CheckoutFilesOptions) {
    this.#projects = options.projects;
    this.#workspaces = options.workspaces;
  }

  async tree(checkout: CheckoutRef): Promise<FileTree> {
    const root = this.#root(checkout);
    const [listed, deleted] = await Promise.all([
      git(root, ["ls-files", "--cached", "--others", "--exclude-standard", "-z"]),
      git(root, ["ls-files", "--deleted", "-z"]),
    ]);
    const gone = new Set(deleted.stdout.split("\0"));
    const paths = new Set(listed.stdout.split("\0").filter((path) => path && !gone.has(path)));
    return { paths: [...paths].toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)) };
  }

  async read(checkout: CheckoutRef, path: string): Promise<FileContent> {
    const root = this.#root(checkout);
    const file = await insideCheckout(root, path);
    if (file === null) return { path, content: null, unshown: "deleted", hash: null };
    const info = await stat(file);
    if (!info.isFile()) throw notFound(path);
    if (info.size > maxReadBytes) {
      return { path, content: null, unshown: "too-large", hash: await hashOf(file) };
    }
    const bytes = await readFile(file);
    const hash = createHash("sha256").update(bytes).digest("hex");
    if (bytes.subarray(0, sniffBytes).includes(0)) {
      return { path, content: null, unshown: "binary", hash };
    }
    return { path, content: bytes.toString("utf8"), unshown: null, hash };
  }

  /** The checkout's folder; a Workspace's only while the lifecycle lets its files be read. */
  #root(checkout: CheckoutRef): string {
    if ("workspaceId" in checkout) return this.#workspaces.worktreePath(checkout.workspaceId);
    const project = this.#projects.get(checkout.projectId);
    if (!project) throw new ProjectError("not-found", `There's no project ${checkout.projectId}`);
    return project.path;
  }
}

/**
 * The real path of `path` in `root`, or null when nothing is there; refused
 * when it leaves the checkout.
 */
async function insideCheckout(root: string, path: string): Promise<string | null> {
  const clean = normalize(path);
  if (isAbsolute(clean) || clean === ".." || clean.startsWith(`..${sep}`)) {
    throw outside(path);
  }
  let real: string;
  try {
    real = await realpath(join(root, clean));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  if (!isInsideOrSame(await realpath(root), real)) throw outside(path);
  return real;
}

async function hashOf(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

function outside(path: string): WorkspaceError {
  return new WorkspaceError("conflict", `${path} is outside the checkout.`, "outside-checkout");
}

function notFound(path: string): WorkspaceError {
  return new WorkspaceError("not-found", `There's no file ${path} in the checkout.`);
}
