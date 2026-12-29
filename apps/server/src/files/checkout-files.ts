// A checkout's files (the Files panel and editing): a Workspace's Worktree or a
// Project's main checkout. The tree is what git sees, tracked or not, without
// what it ignores; a file is read or saved only when its real path, links
// followed, stays inside the checkout. Only a Worktree is saved into, and only
// over the file the draft started from.

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import {
  imageMediaTypeOf,
  maxImageBytes,
  maxReadBytes,
  type CheckoutRef,
  type CodeSearchInput,
  type PromptImage,
  type FileContent,
  type FileSaved,
  type FileTree,
  type FoundInCode,
} from "@loom/contract";
import type { NamedImage } from "../agents/agent.ts";
import { writeFileAtomic } from "../atomic-file.ts";
import { runGitIn } from "../git/git-runner.ts";
import type { Projects } from "../projects/projects.ts";
import { WorkspaceError } from "../workspaces/workspace-error.ts";
import type { Workspaces } from "../workspaces/workspaces.ts";
import { insideCheckout, newFileIn } from "./checkout-path.ts";
import { searchCode } from "./code-search.ts";

const git = (cwd: string, args: string[]) => runGitIn(cwd, args);

/** How many leading bytes decide whether a file is binary: a NUL among them makes it so. */
const sniffBytes = 8000;

export interface CheckoutFilesOptions {
  projects: Pick<Projects, "withRepository">;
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
    const root = this.root(checkout);
    const [listed, deleted] = await Promise.all([
      git(root, ["ls-files", "--cached", "--others", "--exclude-standard", "-z"]),
      git(root, ["ls-files", "--deleted", "-z"]),
    ]);
    const gone = new Set(deleted.stdout.split("\0"));
    const paths = new Set(listed.stdout.split("\0").filter((path) => path && !gone.has(path)));
    return { paths: [...paths].toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)) };
  }

  /** Whether there is a file at the path. Refuses one that leaves the checkout. */
  async has(checkout: CheckoutRef, path: string): Promise<boolean> {
    const file = await insideCheckout(this.root(checkout), path);
    return file !== null && (await stat(file)).isFile();
  }

  async read(checkout: CheckoutRef, path: string): Promise<FileContent> {
    const root = this.root(checkout);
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

  /** The lines that hold a text, in the files `tree` lists. Aborting `signal` stops the search. */
  async search(input: CodeSearchInput, signal?: AbortSignal): Promise<FoundInCode> {
    return searchCode(this.root(input.checkout), input, signal);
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
      this.root(checkout);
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
   * Without a checkout, for a chat that opens no files, none is.
   */
  async promptImages(
    checkout: CheckoutRef | null,
    images: readonly PromptImage[],
  ): Promise<NamedImage[]> {
    return Promise.all(
      images.map(async (image) => {
        if (!("path" in image)) return image;
        if (!checkout) {
          throw new WorkspaceError("invalid", `This chat opens no files, so not ${image.path}.`);
        }
        const mediaType = imageMediaTypeOf(image.path);
        if (!mediaType) {
          throw new WorkspaceError("invalid", `${image.path} isn't an image the agent can take.`);
        }
        const file = await insideCheckout(this.root(checkout), image.path);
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
    const file = await insideCheckout(this.root(checkout), path);
    const info = file === null ? null : await stat(file);
    if (file === null || !info?.isFile()) throw notFound(path);
    return readFile(file);
  }

  /** The checkout's folder; a Workspace's only while the lifecycle lets its files be read. */
  root(checkout: CheckoutRef): string {
    if ("workspaceId" in checkout) return this.#workspaces.worktreePath(checkout.workspaceId);
    return this.#projects.withRepository(checkout.projectId).path;
  }
}

async function hashOf(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

function notFound(path: string): WorkspaceError {
  return new WorkspaceError("not-found", `There's no file ${path} in the checkout.`);
}
