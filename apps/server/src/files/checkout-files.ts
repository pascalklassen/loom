// A checkout's files (plan phase 8, the Files panel and editing): a
// Workspace's Worktree or a Project's main checkout. The tree is what git
// sees, tracked or not, without what it ignores; a file is read or saved only
// when its real path, links followed, stays inside the checkout. Only a
// Worktree is saved into, and only over the file the draft started from.

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, normalize, sep } from "node:path";
import {
  imageMediaTypeOf,
  maxImageBytes,
  maxReadBytes,
  type CheckoutRef,
  type PromptImage,
  type FileContent,
  type FileSaved,
  type FileTree,
} from "@loom/contract";
import type { NamedImage } from "../agents/agent.ts";
import { writeFileAtomic } from "../atomic-file.ts";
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
  workspaces: Pick<Workspaces, "worktreePath" | "savablePath">;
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

  /**
   * Writes a draft over the file it started from (`base`, its hash; null for
   * no file). A file that changed since is left alone and the save refused.
   */
  async save(
    checkout: CheckoutRef,
    path: string,
    content: string,
    base: string | null,
  ): Promise<FileSaved> {
    if ("projectId" in checkout) {
      this.#root(checkout);
      throw new WorkspaceError(
        "conflict",
        "A Project's main checkout is read-only. Edit its files in a workspace.",
        "main-checkout",
      );
    }
    const root = this.#workspaces.savablePath(checkout.workspaceId);
    const existing = await insideCheckout(root, path);
    const info = existing === null ? null : await stat(existing);
    if (info && !info.isFile()) throw notFound(path);
    const current = existing === null ? null : await hashOf(existing);
    if (current !== base) {
      throw new WorkspaceError(
        "conflict",
        `${path} changed on disk since the draft started.`,
        "changed-on-disk",
      );
    }
    const target = existing ?? (await newFileIn(root, path));
    const bytes = Buffer.from(content, "utf8");
    // The file's permissions stay: an executable script stays executable.
    await writeFileAtomic(target, bytes, info ? { mode: info.mode & 0o777 } : {});
    return { hash: createHash("sha256").update(bytes).digest("hex") };
  }

  /**
   * A message's images, ready for the agent: one naming a file is read from
   * the checkout, which it may not leave, and must be an image an agent takes.
   */
  async promptImages(checkout: CheckoutRef, images: readonly PromptImage[]): Promise<NamedImage[]> {
    return Promise.all(
      images.map(async (image) => {
        if (!("path" in image)) return image;
        const mediaType = imageMediaTypeOf(image.path);
        if (!mediaType) {
          throw new WorkspaceError("invalid", `${image.path} isn't an image the agent can take.`);
        }
        const file = await insideCheckout(this.#root(checkout), image.path);
        const info = file === null ? null : await stat(file);
        if (file === null || !info?.isFile()) throw notFound(image.path);
        if (info.size > maxImageBytes) {
          throw new WorkspaceError("invalid", `${image.path} is too large to send as an image.`);
        }
        return { name: image.name, mediaType, data: (await readFile(file)).toString("base64") };
      }),
    );
  }

  /**
   * An image tab's bytes, read like `read`: inside the checkout, links
   * followed. NOT_FOUND when nothing is there.
   */
  async imageBytes(checkout: CheckoutRef, path: string): Promise<Buffer> {
    const file = await insideCheckout(this.#root(checkout), path);
    const info = file === null ? null : await stat(file);
    if (file === null || !info?.isFile()) throw notFound(path);
    return readFile(file);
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

/**
 * Where a file that isn't there yet goes: its folder is made, and must stay
 * inside the checkout once links are followed.
 */
async function newFileIn(root: string, path: string): Promise<string> {
  const clean = normalize(path);
  const folder = join(root, dirname(clean));
  await mkdir(folder, { recursive: true });
  const real = await realpath(folder);
  if (!isInsideOrSame(await realpath(root), real)) throw outside(path);
  return join(real, basename(clean));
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
