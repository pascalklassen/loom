// Watches one checkout's files: the platform's change events through
// @parcel/watcher, debounced, settled against the disk and told as created,
// changed or deleted, by the path `files.tree` lists. What git ignores is never
// told: folders ignored when the watch starts aren't watched at all, which
// keeps `node_modules` off Linux's inotify, and a batch's paths go through
// `git check-ignore`. Nor are `.git` or the temp files atomic writes leave
// beside their target for a moment (atomic-file.ts).
//
// The checkout's own git folder is watched apart: staging or committing changes
// no file of the checkout, only the index, HEAD and their logs, so a change
// there is told on its own, debounced, for git status. In a linked Worktree
// that folder is `.git/worktrees/<name>` of the main repository.

import { lstat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type { FileChange } from "@loom/contract";
import { CommandError, runGitIn } from "../git/git-runner.ts";
import {
  watcherBinding,
  watcherBindingPath,
  type WatcherBinding,
  type WatcherCallback,
} from "./native-watcher.ts";
import { WatcherHost } from "./watcher-host.ts";

export interface CheckoutWatch {
  /**
   * Resolves once changes are told, or the watch failed to start; what
   * changed before then never is. Never rejects.
   */
  ready: Promise<void>;
  /** Stops watching; resolves once nothing more will be told. */
  close(): Promise<void>;
}

export interface WatchCheckoutOptions {
  /** Quiet time after the last event before a batch is told. */
  debounceMs?: number;
  /** The longest a batch waits while events keep coming. */
  maxWaitMs?: number;
  /** Test seam: the native binding. */
  binding?: WatcherBinding;
}

/**
 * Starts watching `root`; `onChanges` gets each settled batch, and
 * `onGitChange` is called a short while after the checkout's git folder changes.
 * `onLost` is called when the platform ends the watch by itself, as it does when
 * too much changes at once: nothing more is told then. It still has to be closed.
 */
export type WatchCheckout = (
  root: string,
  onChanges: (changes: FileChange[]) => void,
  onGitChange?: () => void,
  onLost?: () => void,
) => CheckoutWatch;

/** On Windows the binding may take its process down as a watch ends (watcher-host.ts). */
const systemBinding = (): WatcherBinding =>
  process.platform === "win32" ? new WatcherHost(watcherBindingPath()) : watcherBinding();

const git = (cwd: string, args: string[], input?: string) =>
  runGitIn(cwd, args, input === undefined ? {} : { input });

/** `.<name>.<12 hex>.tmp`, as writeFileAtomic names its temp file. */
const atomicTemp = /(^|\/)\.[^/]+\.[0-9a-f]{12}\.tmp$/;

/** What the platform reported for one path within a batch. */
interface Seen {
  first: "create" | "update" | "delete";
}

export function watchCheckout(
  root: string,
  onChanges: (changes: FileChange[]) => void,
  onGitChange?: () => void,
  onLost?: () => void,
  options: WatchCheckoutOptions = {},
): CheckoutWatch {
  const debounceMs = options.debounceMs ?? 100;
  const maxWaitMs = options.maxWaitMs ?? 1000;
  const pending = new Map<string, Seen>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let batchStarted = 0;
  let closed = false;
  let flushing = Promise.resolve();

  const flush = () => {
    timer = null;
    const batch = [...pending];
    pending.clear();
    flushing = flushing
      .then(() => settle(root, batch))
      .then((changes) => {
        if (changes.length > 0 && !closed) onChanges(changes);
      })
      .catch((error: unknown) => console.error(`[files] watching ${root}:`, error));
  };

  const callback: WatcherCallback = (error, events) => {
    if (error) {
      console.error(`[files] watching ${root}:`, error);
      if (!closed) onLost?.();
      return;
    }
    if (closed) return;
    for (const event of events) {
      const path = relative(root, event.path).split(sep).join("/");
      if (!path || path.startsWith("../") || path === "..") continue;
      if (!pending.has(path)) pending.set(path, { first: event.type });
    }
    if (pending.size === 0) return;
    if (timer === null) batchStarted = Date.now();
    else clearTimeout(timer);
    const wait = Math.min(debounceMs, Math.max(0, batchStarted + maxWaitMs - Date.now()));
    timer = setTimeout(flush, wait);
  };

  const binding = options.binding ?? systemBinding();
  const started = (async () => {
    const watcherOptions = { ignorePaths: [join(root, ".git"), ...(await ignoredFolders(root))] };
    await binding.subscribe(root, callback, watcherOptions);
    return watcherOptions;
  })();
  started.catch((error: unknown) => console.error(`[files] can't watch ${root}:`, error));

  const gitWatch = onGitChange
    ? watchGitFolder(root, binding, debounceMs, onGitChange, onLost)
    : null;

  return {
    ready: Promise.all([settled(started), gitWatch?.ready]).then(() => {}),
    async close() {
      closed = true;
      if (timer !== null) clearTimeout(timer);
      const watcherOptions = await started.catch(() => null);
      if (watcherOptions) await binding.unsubscribe(root, callback, watcherOptions);
      await gitWatch?.close();
      await flushing;
    },
  };
}

/** Resolves when `promise` settles, either way. */
function settled(promise: Promise<unknown>): Promise<void> {
  return promise.then(
    () => {},
    () => {},
  );
}

/** Calls `onChange` once the checkout's git folder has been quiet for `debounceMs` after a change. */
function watchGitFolder(
  root: string,
  binding: WatcherBinding,
  debounceMs: number,
  onChange: () => void,
  onLost: (() => void) | undefined,
): CheckoutWatch {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;
  const callback: WatcherCallback = (error) => {
    if (error) {
      console.error(`[files] watching git in ${root}:`, error);
      if (!closed) onLost?.();
      return;
    }
    if (closed) return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (!closed) onChange();
    }, debounceMs);
  };
  const started = (async () => {
    const { stdout } = await git(root, ["rev-parse", "--absolute-git-dir"]);
    const folder = stdout.trim();
    // A main repository's git folder also holds every object: those change with every write.
    const watcherOptions = { ignorePaths: [join(folder, "objects")] };
    await binding.subscribe(folder, callback, watcherOptions);
    return { folder, watcherOptions };
  })();
  started.catch((error: unknown) => console.error(`[files] can't watch git in ${root}:`, error));
  return {
    ready: settled(started),
    async close() {
      closed = true;
      if (timer !== null) clearTimeout(timer);
      const watching = await started.catch(() => null);
      if (watching) await binding.unsubscribe(watching.folder, callback, watching.watcherOptions);
    },
  };
}

/** The folders git ignores as a whole, absolute: they aren't watched. */
async function ignoredFolders(root: string): Promise<string[]> {
  const { stdout } = await git(root, [
    "ls-files",
    "--others",
    "--ignored",
    "--exclude-standard",
    "--directory",
    "-z",
  ]);
  return stdout
    .split("\0")
    .filter((entry) => entry.endsWith("/"))
    .map((folder) => join(root, folder.slice(0, -1)));
}

/**
 * One batch as the client should see it: what is on disk now decides. A path
 * that came and went within the batch is left out; a new folder is told as
 * the files in it.
 */
async function settle(root: string, batch: [string, Seen][]): Promise<FileChange[]> {
  const files = new Map<string, FileChange["kind"]>();
  const newFolders: string[] = [];
  for (const [path, seen] of batch) {
    if (path === ".git" || path.startsWith(".git/") || atomicTemp.test(path)) continue;
    const onDisk = await kindOnDisk(join(root, path));
    if (onDisk === "folder") {
      if (seen.first !== "update") newFolders.push(path);
    } else if (onDisk === "file") {
      files.set(path, seen.first === "create" ? "created" : "changed");
    } else if (seen.first !== "create") {
      files.set(path, "deleted");
    }
  }
  if (newFolders.length > 0) {
    // Folder names are paths, never patterns.
    const { stdout } = await git(root, [
      "--literal-pathspecs",
      "ls-files",
      "--cached",
      "--others",
      "--exclude-standard",
      "-z",
      "--",
      ...newFolders,
    ]);
    // One written before the platform watched its folder is told as updated only.
    const made = batch.flatMap(([path, { first }]) => (first === "create" ? [`${path}/`] : []));
    for (const path of stdout.split("\0")) {
      if (path && (!files.has(path) || made.some((folder) => path.startsWith(folder)))) {
        files.set(path, "created");
      }
    }
  }
  const ignored = await ignoredOf(root, [...files.keys()]);
  return [...files].filter(([path]) => !ignored.has(path)).map(([path, kind]) => ({ kind, path }));
}

async function kindOnDisk(path: string): Promise<"file" | "folder" | null> {
  try {
    // A link is a file to git, wherever it points.
    return (await lstat(path)).isDirectory() ? "folder" : "file";
  } catch {
    return null;
  }
}

/** Which of `paths` git ignores. Tracked files never are. */
async function ignoredOf(root: string, paths: string[]): Promise<Set<string>> {
  if (paths.length === 0) return new Set();
  try {
    const { stdout } = await git(root, ["check-ignore", "--stdin", "-z"], `${paths.join("\0")}\0`);
    return new Set(stdout.split("\0").filter(Boolean));
  } catch (error) {
    // Exit 1: none of them is ignored.
    if (error instanceof CommandError && error.exitCode === 1) return new Set();
    throw error;
  }
}
