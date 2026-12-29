// What this device keeps of Pages that isn't sent yet: in localStorage, which is
// there at once, also as the window goes. One entry for each open copy, under its
// Page's id, so that two tabs never write over each other's.
//
// A copy holds a lock by its entry's name for as long as it lives; the browser lets
// go of it when the tab is gone, however that went. Every other tab waits for that
// lock, and whoever gets it finds what is left and sends it (`PageSync` with `unsent`).

import {
  changesToName,
  PageSync,
  wordsToCopy,
  type PageServer,
  type PageWindow,
  type Unsent,
  type UnsentKeeper,
} from "@loom/pages";
import { z } from "zod";
import { useUnsent, type Undelivered } from "./unsent-store.ts";

// -- the entries

const prefix = "loom.unsent.";
const newEntry = (pageId: string) => `${prefix}${pageId}.${crypto.randomUUID()}`;
const pageOf = (entry: string) => entry.slice(prefix.length).split(".")[0]!;

// What another build left is checked as far as it is read here; its documents are
// checked where they are opened.
const kept = z.looseObject({
  format: z.number(),
  client: z.string(),
  called: z.string(),
});

function read(entry: string): Unsent | null {
  try {
    const parsed = kept.safeParse(JSON.parse(localStorage.getItem(entry) ?? "null"));
    return parsed.success ? (parsed.data as unknown as Unsent) : null;
  } catch {
    return null;
  }
}

/** False when the browser has no room for it, or lets nothing be kept. */
function write(entry: string, unsent: Unsent): boolean {
  try {
    localStorage.setItem(entry, JSON.stringify(unsent));
    return true;
  } catch {
    return false;
  }
}

function remove(entry: string): void {
  try {
    localStorage.removeItem(entry);
  } catch {
    // Nothing can be kept there, so nothing is.
  }
}

const isThere = (entry: string) => {
  try {
    return localStorage.getItem(entry) !== null;
  } catch {
    return false;
  }
};

// -- the copies in this tab

/** The copies that may still have something to keep. */
const copies = new Set<PageSync>();

/** Keeps for one copy, under `entry`. `done` hears once the copy is over. */
function keeperOf(entry: string, done: () => void): UnsentKeeper {
  let wasThere = isThere(entry);
  const noLongerWaiting = () =>
    useUnsent.setState(({ waiting, trouble }) => {
      const left = new Set(waiting);
      left.delete(entry);
      return { waiting: left, trouble: left.size === 0 ? null : trouble };
    });
  return {
    keep: (unsent) => {
      const cleared = wasThere && !isThere(entry);
      const isKept = write(entry, unsent);
      wasThere = isKept;
      useUnsent.setState(({ waiting, trouble }) => {
        const why = isKept ? (cleared ? "cleared" : null) : "full";
        return {
          waiting: waiting.has(entry) ? waiting : new Set([...waiting, entry]),
          trouble: why
            ? { why, words: (nameOf) => wordsToCopy(unsent, nameOf) }
            : trouble?.why === "full"
              ? null
              : trouble,
        };
      });
    },
    forget: () => {
      remove(entry);
      wasThere = false;
      noLongerWaiting();
    },
    leave: () => {
      noLongerWaiting();
      done();
    },
  };
}

/** Holds an entry's lock, once it is free, until the promise `work` returns is over. */
const withLock = (entry: string, work: () => Promise<void>) =>
  void navigator.locks.request(entry, work);

/** A window's copy of a Page. What it can't send is kept here. */
export function openCopy(pageId: string, server: PageServer, window: PageWindow): PageSync {
  const entry = newEntry(pageId);
  const { promise: over, resolve: done } = Promise.withResolvers<void>();
  withLock(entry, () => over);
  const copy: PageSync = new PageSync(
    server,
    {
      ...window,
      stopped: (why) => {
        if (why !== "outdated") undeliverable(entry);
        window.stopped(why);
      },
    },
    {
      keeper: keeperOf(entry, () => {
        copies.delete(copy);
        done();
      }),
    },
  );
  copies.add(copy);
  return copy;
}

// -- what copies that are gone had left

const nothing = () => {};

/** Entries whose lock this tab waits for. */
const awaited = new Set<string>();

/**
 * Sends what is kept under `entry` as soon as no copy holds it any more; `refused`
 * hears when the server won't take it.
 */
function sendOnceFree(
  entry: string,
  serverOf: (pageId: string) => PageServer,
  refused: (words: Undelivered) => void,
): void {
  if (awaited.has(entry)) return;
  awaited.add(entry);
  withLock(entry, () => {
    awaited.delete(entry);
    const unsent = read(entry);
    if (!unsent) return Promise.resolve();
    const { promise: over, resolve: done } = Promise.withResolvers<void>();
    const stopped: PageWindow["stopped"] = (why) => {
      if (why === "outdated") return;
      const words = undeliverable(entry);
      if (words) refused(words);
    };
    const copy: PageSync = new PageSync(
      serverOf(pageOf(entry)),
      { opened: nothing, titled: nothing, iconSent: nothing, stopped },
      {
        unsent,
        keeper: keeperOf(entry, () => {
          copies.delete(copy);
          done();
        }),
      },
    );
    copies.add(copy);
    return over;
  });
}

/** Has it shown, its words to copy, or lets go of it when nothing in it would be missed. */
function undeliverable(entry: string): Undelivered | null {
  const unsent = read(entry);
  if (!unsent) return null;
  if (!hasWords(unsent) && changesToName(unsent).length === 0) {
    remove(entry);
    return null;
  }
  const shown = { pageId: pageOf(entry), called: unsent.called, unsent };
  useUnsent.setState(({ undelivered }) => ({ undelivered: { ...undelivered, [entry]: shown } }));
  return shown;
}

/** Whether there is something to copy. A link to a Page counts too, whatever that is called. */
export const hasWords = (unsent: Unsent): boolean => wordsToCopy(unsent, () => "Page") !== "";

/** Takes what was shown off the device. What it returns puts them back. */
export function removeUndelivered(entry: string): () => void {
  const json = localStorage.getItem(entry);
  const { [entry]: shown, ...undelivered } = useUnsent.getState().undelivered;
  remove(entry);
  useUnsent.setState({ undelivered });
  return () => {
    if (json === null || !shown) return;
    localStorage.setItem(entry, json);
    useUnsent.setState((state) => ({ undelivered: { ...state.undelivered, [entry]: shown } }));
  };
}

/** Sends what this device keeps of copies that are gone. */
export function sendKept(
  serverOf: (pageId: string) => PageServer,
  refused: (words: Undelivered) => void,
): void {
  for (const entry of Object.keys(localStorage)) {
    if (entry.startsWith(prefix)) sendOnceFree(entry, serverOf, refused);
  }
}

/** What a field holds back for a moment, handed to its Page before that is kept. */
const heldBack = new Set<() => void>();
/** `handIn` is called when the window may be about to go. What it returns ends that. */
export function beforeKeeping(handIn: () => void): () => void {
  heldBack.add(handIn);
  return () => heldBack.delete(handIn);
}

function keepAll(): void {
  for (const handIn of heldBack) handIn();
  for (const copy of copies) copy.keep();
}

/**
 * From now on nothing that is typed here stays unsent: not in this tab, nor in one that
 * goes. What it returns ends that, which only a story does.
 */
export function startSendingKept(
  serverOf: (pageId: string) => PageServer,
  refused: (words: Undelivered) => void,
): () => void {
  sendKept(serverOf, refused);
  const over = new AbortController();
  const { signal } = over;
  // What another tab keeps or lets go of.
  window.addEventListener(
    "storage",
    ({ key: entry, newValue }) => {
      if (!entry?.startsWith(prefix)) return;
      if (newValue !== null) return sendOnceFree(entry, serverOf, refused);
      const { [entry]: _removed, ...undelivered } = useUnsent.getState().undelivered;
      useUnsent.setState({ undelivered });
    },
    { signal },
  );
  window.addEventListener("pagehide", keepAll, { signal });
  document.addEventListener("visibilitychange", keepAll, { signal });
  return () => over.abort();
}
