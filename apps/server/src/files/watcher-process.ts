// @parcel/watcher's native binding in a process of its own: it watches what the server
// asks for (watcher-host.ts, which starts it) until the server ends it, or is gone itself.
//
// Built as a file of its own beside main.mjs, so it imports nothing of the server's.

import { createRequire } from "node:module";
import type { WatcherBinding, WatcherEvent, WatcherOptions } from "./native-watcher.ts";

/** What the server asks for: one more folder to watch. */
export interface WatcherRequest {
  id: number;
  dir: string;
  options: WatcherOptions;
}

/** What this process tells the server of it. */
export type WatcherMessage =
  | { id: number; type: "watching" }
  /** It can't be watched, and nothing more is told of it. */
  | { id: number; type: "failed"; why: string }
  | { id: number; type: "events"; error: string | null; events: WatcherEvent[] };

const [bindingPath] = process.argv.slice(2);
if (!bindingPath || !process.send) throw new Error("Only the server starts this.");
const binding = createRequire(import.meta.url)(bindingPath) as WatcherBinding;
const tell = (message: WatcherMessage) => void process.send!(message);
/**
 * On Windows the binding says that it watches as soon as its thread was asked to, and what
 * changes before that has begun is never told. The thread has this long for it.
 */
const beginsMs = process.platform === "win32" ? 100 : 0;

process.on("disconnect", () => process.exit(0));
process.on("message", ({ id, dir, options }: WatcherRequest) => {
  binding
    .subscribe(
      dir,
      (error, events) => tell({ id, type: "events", error: error?.message ?? null, events }),
      options,
    )
    .then(
      () => setTimeout(() => tell({ id, type: "watching" }), beginsMs),
      (error: unknown) =>
        tell({ id, type: "failed", why: error instanceof Error ? error.message : String(error) }),
    );
});
