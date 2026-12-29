// File drafts: the person's unsaved edits, one per Workspace and path, kept in
// the browser's storage so a reload doesn't lose them. Each draft records the
// hash of the file it started from; saving sends it, and the server refuses
// when the file on disk is another one now. A Project's main checkout is
// read-only, so it has no drafts.
//
// Every window of the browser shares them: each takes the others' in as they are
// written, and once more before it writes itself, so it writes over none.

import { toast } from "@loom/ui/components/sonner";
import { z } from "zod";
import { workspaceFileKey } from "./file-keys.ts";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { useShallow } from "zustand/react/shallow";

export interface Draft {
  /** The edited text. */
  content: string;
  /** The hash of the file the draft started from, or null when it started from no file. */
  base: string | null;
}

interface DraftsState {
  drafts: Record<string, Draft>;
  /**
   * Records the edited text. A new draft starts from `base`; an existing one
   * keeps its own, so an edit never hides a change on disk. Where another window
   * edited the file since this one last heard, its text stays, and the person is told.
   */
  edit(key: string, content: string, base: string | null): void;
  /** The draft now starts from another file: the one on disk, which it will overwrite. */
  rebase(key: string, base: string | null): void;
  /** The draft was saved as `content`, giving the file `hash`: it is gone unless typed on since. */
  saved(key: string, content: string, hash: string): void;
  drop(key: string): void;
}

const draft = z.object({ content: z.string(), base: z.string().nullable() });
const stored = z.object({ drafts: z.record(z.string(), draft) });

const storageName = "loom.drafts";
/** What the storage held as this window last read or wrote it. */
let lastSeen: string | null = null;

/** Takes in what other windows wrote since. */
function takeIn(): void {
  if (localStorage.getItem(storageName) !== lastSeen) void useDrafts.persist.rehydrate();
}

export const useDrafts = create<DraftsState>()(
  persist(
    (set, get) => {
      const change = (next: (drafts: Record<string, Draft>) => Record<string, Draft>) => {
        takeIn();
        set((state) => ({ drafts: next(state.drafts) }));
      };
      return {
        drafts: {},
        edit: (key, content, base) => {
          const known = get().drafts[key];
          takeIn();
          const now = get().drafts[key];
          if (now && now.content !== known?.content && now.content !== content) {
            toast.warning(`${key.slice(key.indexOf("/") + 1)} was edited in another window`, {
              description: "What you just typed here was left out.",
            });
            return;
          }
          // One saved or dropped elsewhere meanwhile goes on from the file it started from.
          change((drafts) => ({
            ...drafts,
            [key]: { content, base: (now ?? known)?.base ?? base },
          }));
        },
        rebase: (key, base) =>
          change((drafts) =>
            drafts[key] ? { ...drafts, [key]: { ...drafts[key], base } } : drafts,
          ),
        saved: (key, content, hash) =>
          change((drafts) => {
            const current = drafts[key];
            if (!current) return drafts;
            if (current.content === content) return without(drafts, key);
            return { ...drafts, [key]: { ...current, base: hash } };
          }),
        drop: (key) => change((drafts) => without(drafts, key)),
      };
    },
    {
      name: storageName,
      storage: createJSONStorage(() => ({
        getItem: (name) => (lastSeen = localStorage.getItem(name)),
        setItem: (name, value) => {
          localStorage.setItem(name, value);
          lastSeen = value;
        },
        removeItem: (name) => localStorage.removeItem(name),
      })),
      partialize: (state) => ({ drafts: state.drafts }),
      // What another build or a hand left in storage is checked, not trusted.
      merge: (persisted, current) => {
        const parsed = stored.safeParse(persisted);
        return parsed.success ? { ...current, drafts: parsed.data.drafts } : current;
      },
    },
  ),
);

window.addEventListener("storage", ({ key }) => {
  if (key === storageName) takeIn();
});

/** A draft's key: its Workspace and its path in the Worktree. */
export const draftKey = workspaceFileKey;

/** The draft of a Workspace's file, if the person has one. */
export function useDraft(workspaceId: string | null, path: string | undefined): Draft | undefined {
  return useDrafts((state) =>
    workspaceId && path ? state.drafts[draftKey(workspaceId, path)] : undefined,
  );
}

/** The paths of the Workspace's files that have a draft. */
export function useDraftPaths(workspaceId: string | null): string[] {
  return useDrafts(
    useShallow((state) => {
      if (!workspaceId) return [];
      const inWorkspace = draftKey(workspaceId, "");
      return Object.keys(state.drafts)
        .filter((key) => key.startsWith(inWorkspace))
        .map((key) => key.slice(inWorkspace.length));
    }),
  );
}

function without(drafts: Record<string, Draft>, key: string): Record<string, Draft> {
  const { [key]: _gone, ...rest } = drafts;
  return rest;
}
