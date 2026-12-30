// The native watcher as Loom uses it on Windows: in a process of its own, which ends
// with the last of its watches. There the binding gives a watch's memory back while the
// system may still write to it (parcel-bundler/watcher#262), and takes the whole process
// down with it, now and then: ending a watch could end Loom. A process that ends gives
// everything back in the right order, so nothing here ever asks the binding to unsubscribe.

import { fork, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cleanEnvironment } from "../processes/process-tree.ts";
import type { WatcherBinding, WatcherCallback, WatcherOptions } from "./native-watcher.ts";
import type { WatcherMessage, WatcherRequest } from "./watcher-process.ts";

/** Built beside main.mjs (vite.config.ts); from source it is the file next to this one. */
const built = fileURLToPath(new URL("./watcher-process.mjs", import.meta.url));
const source = fileURLToPath(new URL("./watcher-process.ts", import.meta.url));

interface Watch {
  dir: string;
  callback: WatcherCallback;
  started: PromiseWithResolvers<void>;
}

/** The watches of one checkout: a folder is let go of once all of them have ended. */
export class WatcherHost implements WatcherBinding {
  readonly #bindingPath: string;
  readonly #watches = new Map<number, Watch>();
  #lastId = 0;
  #child: ChildProcess | null = null;

  /** `bindingPath` is the native binary's. */
  constructor(bindingPath: string) {
    this.#bindingPath = bindingPath;
  }

  subscribe(dir: string, callback: WatcherCallback, options: WatcherOptions): Promise<void> {
    const id = (this.#lastId += 1);
    const started = Promise.withResolvers<void>();
    this.#watches.set(id, { dir, callback, started });
    this.#child ??= this.#start();
    this.#child.send({ id, dir, options } satisfies WatcherRequest);
    return started.promise;
  }

  async unsubscribe(dir: string, callback: WatcherCallback): Promise<void> {
    for (const [id, watch] of this.#watches) {
      if (watch.dir === dir && watch.callback === callback) this.#watches.delete(id);
    }
    await this.#endWithTheLast();
  }

  #start(): ChildProcess {
    // Under Electron this process is its binary, which has to be told to be Node.
    const child = fork(existsSync(built) ? built : source, [this.#bindingPath], {
      env: { ...cleanEnvironment(), ELECTRON_RUN_AS_NODE: "1" },
      execArgv: [],
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    child.on("message", (message: WatcherMessage) => this.#told(message));
    child.on("error", (error) => this.#lost(child, error));
    child.on("exit", (code, by) =>
      this.#lost(child, new Error(`The file watcher's process ended (${code ?? by})`)),
    );
    return child;
  }

  #told(message: WatcherMessage): void {
    const watch = this.#watches.get(message.id);
    if (!watch) return;
    if (message.type === "watching") watch.started.resolve();
    else if (message.type === "events") {
      watch.callback(message.error === null ? null : new Error(message.error), message.events);
    } else {
      this.#watches.delete(message.id);
      watch.started.reject(new Error(message.why));
      void this.#endWithTheLast();
    }
  }

  /** It ended by itself: whoever waits or listens hears why, and the next watch starts another. */
  #lost(child: ChildProcess, error: Error): void {
    if (this.#child !== child) return;
    this.#child = null;
    const watches = [...this.#watches.values()];
    this.#watches.clear();
    for (const { started, callback } of watches) {
      started.reject(error);
      callback(error, []);
    }
  }

  /** Resolves once the process is gone, and with it its hold on the folders. */
  async #endWithTheLast(): Promise<void> {
    const child = this.#child;
    if (!child || this.#watches.size > 0) return;
    this.#child = null;
    if (child.exitCode !== null || child.signalCode !== null) return;
    await new Promise<void>((resolve) => {
      child.once("exit", () => resolve());
      // It never started.
      child.once("error", () => resolve());
      child.kill("SIGKILL");
    });
  }
}
