// @parcel/watcher's native binding: the platform's own change events, batched.
// The server is one bundled file and a native addon can't be bundled, so the
// build copies the platform's prebuilt binary beside it (vite.config.ts), as it
// does loom-job. In a source checkout it loads from the platform's package,
// which @parcel/watcher depends on.
//
// Only the binding is used. @parcel/watcher's JavaScript wrapper adds glob
// patterns, and Loom ignores plain paths, which the binding takes as they are.

import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

export interface WatcherEvent {
  /** Absolute. */
  path: string;
  type: "create" | "update" | "delete";
}

export interface WatcherOptions {
  /** Absolute paths whose changes, and whose folders' changes, aren't reported. */
  ignorePaths?: string[];
}

export type WatcherCallback = (error: Error | null, events: WatcherEvent[]) => void;

/** What the binding offers; unsubscribe takes the same callback and options as subscribe. */
export interface WatcherBinding {
  subscribe(dir: string, callback: WatcherCallback, options: WatcherOptions): Promise<void>;
  unsubscribe(dir: string, callback: WatcherCallback, options: WatcherOptions): Promise<void>;
}

/** The binary's name beside the server's bundle. */
export const watcherBindingName = "parcel-watcher.node";

/** The package that holds the prebuilt binary for this platform. */
export function watcherPackage(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
  glibc: () => boolean = hasGlibc,
): string {
  const name = `@parcel/watcher-${platform}-${arch}`;
  if (platform !== "linux") return name;
  return `${name}-${glibc() ? "glibc" : "musl"}`;
}

function hasGlibc(): boolean {
  const report = process.report?.getReport() as
    | { header?: { glibcVersionRuntime?: string } }
    | undefined;
  return Boolean(report?.header?.glibcVersionRuntime);
}

/** Where the binary is. Throws when neither the built nor the installed one is there. */
export function watcherBindingPath(): string {
  const beside = fileURLToPath(new URL(`./${watcherBindingName}`, import.meta.url));
  if (existsSync(beside)) return beside;
  // Named through a variable, so the bundler leaves the lookup to run time.
  const watcherModule = "@parcel/watcher";
  const { resolve } = createRequire(import.meta.url);
  return createRequire(resolve(watcherModule)).resolve(watcherPackage());
}

/** Loads the binding into this process, once: not on Windows (watcher-host.ts). */
export function watcherBinding(): WatcherBinding {
  const require = createRequire(import.meta.url);
  return require(watcherBindingPath()) as WatcherBinding;
}
