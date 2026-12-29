// The messages that wait for their files (composer-store.ts), kept on this device until
// they go, as the files themselves are (attachments/kept-files.ts): closing Loom doesn't
// end one that was sent. Another window takes it over, or Loom as it starts again. A
// message that is only being written isn't kept.

import { toast } from "@loom/ui/components/sonner";
import type { AttachmentServer } from "../attachments/attachment-server.ts";
import { keepForMessage, sendKeptNow } from "../attachments/sending.ts";
import type { AgentWay } from "./agent-choice.tsx";
import { isWritten, useComposerStore, type SendsTo, type Sent } from "./composer-store.ts";
import { attachmentsOf } from "./context-chips.ts";

interface KeptMessage extends Sent {
  /** The composer it is of. */
  key: string;
  to: SendsTo;
  way: Partial<AgentWay>;
}

/** In localStorage. One window at a time has the lock of the same name, and sends it. */
const prefix = "loom.message-to-send.";

/** Those of this window, by their composer. */
interface Held {
  name: string;
  /** As it is kept now; "" while it isn't. */
  kept: string;
  letGo: () => void;
}

/** Keeps this window's messages while they wait, and takes over those of windows that are gone. */
export function keepWaitingMessages(server: AttachmentServer): () => void {
  const held = new Map<string, Held>();
  let isOver = false;

  const keep = () => {
    const { sendsLater, adding, words, mentions, chips, ways } = useComposerStore.getState();
    for (const [key, each] of held) {
      if (sendsLater[key]) continue;
      localStorage.removeItem(each.name);
      each.letGo();
      held.delete(key);
    }
    for (const [key, to] of Object.entries(sendsLater)) {
      if (to === null) continue;
      const each = held.get(key) ?? holdNew();
      held.set(key, each);
      const message = {
        key,
        to,
        words: words[key] ?? "",
        mentions: mentions[key] ?? [],
        chips: chips[key] ?? [],
        way: ways[key] ?? {},
      } satisfies KeptMessage;
      // Without a file that is still being made ready it would go as something else.
      const kept = adding[key]?.length ? "" : JSON.stringify(message);
      if (kept === each.kept) continue;
      each.kept = kept;
      write(each);
      for (const { id, name } of attachmentsOf(message.chips)) keepForMessage(id, name);
    }
  };

  /** Waits until no other window has it. If it is still there then, this one goes on with it. */
  const takeOver = (name: string) =>
    void navigator.locks.request(name, async () => {
      if (isOver || localStorage.getItem(name) === null) return;
      // Its files first: without them it would look as if they were there.
      await sendKeptNow(server);
      const kept = localStorage.getItem(name);
      if (isOver || kept === null) return;
      const message = JSON.parse(kept) as KeptMessage;
      const { restore, setWay, sendLater } = useComposerStore.getState();
      const hasOthers = isWritten(message.key);
      restore(message.key, message);
      if (hasOthers) {
        localStorage.removeItem(name);
        toast("A message that waited for its files wasn't sent", {
          description: "It is in its message box again, before what you wrote there since.",
          duration: Infinity,
        });
        return;
      }
      setWay(message.key, message.way);
      const { promise, resolve } = Promise.withResolvers<void>();
      held.set(message.key, { name, kept, letGo: resolve });
      sendLater(message.key, message.to);
      for (const { id, name: called } of attachmentsOf(message.chips)) keepForMessage(id, called);
      await promise;
    });

  const hear = ({ key, oldValue, newValue }: StorageEvent) => {
    if (key?.startsWith(prefix) && oldValue === null && newValue !== null) takeOver(key);
  };
  for (const name of Object.keys(localStorage)) if (name.startsWith(prefix)) takeOver(name);
  window.addEventListener("storage", hear);
  const stop = useComposerStore.subscribe(keep);
  keep();
  return () => {
    isOver = true;
    stop();
    window.removeEventListener("storage", hear);
    for (const { letGo } of held.values()) letGo();
  };
}

function holdNew(): Held {
  const name = `${prefix}${crypto.randomUUID()}`;
  const { promise, resolve } = Promise.withResolvers<void>();
  // Asked for before anything is kept, so before any other window hears of it.
  void navigator.locks.request(name, () => promise);
  return { name, kept: "", letGo: resolve };
}

function write({ name, kept }: Held): void {
  try {
    if (kept === "") localStorage.removeItem(name);
    else localStorage.setItem(name, kept);
  } catch {
    // This device has no room: it goes as long as this window is there.
  }
}
