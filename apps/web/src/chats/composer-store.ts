// Composer drafts (docs/decisions/frontend-state.md, "Local UI"): what the
// person has typed and not sent, per Chat, kept while they move around, with
// the context chips added to it (docs/decisions/ui-and-editor.md, Context
// chips). `new:<projectId>` holds a Project's next Chat.

import { create } from "zustand";
import { chipKey, type ContextChip } from "./context-chips.ts";

/** What a composer sent, put back when sending fails. */
export interface Sent {
  words: string;
  chips: ContextChip[];
}

interface ComposerState {
  drafts: Record<string, string>;
  /** The context chips of each draft. */
  chips: Record<string, ContextChip[]>;
  /** The Agent panel's composer shown now, which context from a menu goes to. */
  agentComposer: string | null;
  /** Context added by a menu while no Agent panel composer shows: the next one takes it. */
  waiting: ContextChip[];
  setDraft(key: string, text: string): void;
  clearDraft(key: string): void;
  /** Adds chips to a draft; one it holds already isn't added twice. */
  addChips(key: string, chips: readonly ContextChip[]): void;
  removeChip(key: string, chip: ContextChip): void;
  /** Clears a draft's words and chips. */
  clearComposer(key: string): void;
  /** Puts back what a composer sent. */
  restore(key: string, sent: Sent): void;
  setAgentComposer(key: string | null): void;
  /** Context for the Agent panel's composer, from a menu. */
  addToAgentContext(chips: readonly ContextChip[]): void;
}

export const useComposerStore = create<ComposerState>()((set, get) => ({
  drafts: {},
  chips: {},
  agentComposer: null,
  waiting: [],
  setDraft: (key, text) => set((state) => ({ drafts: { ...state.drafts, [key]: text } })),
  clearDraft: (key) =>
    set((state) => {
      const { [key]: _gone, ...drafts } = state.drafts;
      return { drafts };
    }),
  addChips: (key, added) =>
    set((state) => ({ chips: { ...state.chips, [key]: merged(state.chips[key] ?? [], added) } })),
  removeChip: (key, chip) =>
    set((state) => ({
      chips: {
        ...state.chips,
        [key]: (state.chips[key] ?? []).filter((other) => chipKey(other) !== chipKey(chip)),
      },
    })),
  clearComposer: (key) =>
    set((state) => {
      const { [key]: _words, ...drafts } = state.drafts;
      const { [key]: _chips, ...chips } = state.chips;
      return { drafts, chips };
    }),
  restore: (key, sent) =>
    set((state) => ({
      drafts: { ...state.drafts, [key]: sent.words },
      chips: { ...state.chips, [key]: merged(sent.chips, state.chips[key] ?? []) },
    })),
  setAgentComposer: (key) => {
    const { waiting } = get();
    if (key === null || waiting.length === 0) {
      set({ agentComposer: key });
      return;
    }
    set({ agentComposer: key, waiting: [] });
    get().addChips(key, waiting);
  },
  addToAgentContext: (added) => {
    const { agentComposer } = get();
    if (agentComposer) get().addChips(agentComposer, added);
    else set((state) => ({ waiting: merged(state.waiting, added) }));
  },
}));

function merged(chips: readonly ContextChip[], added: readonly ContextChip[]): ContextChip[] {
  const keys = new Set(chips.map(chipKey));
  const result = [...chips];
  for (const chip of added) {
    if (keys.has(chipKey(chip))) continue;
    keys.add(chipKey(chip));
    result.push(chip);
  }
  return result;
}

export const newChatDraftKey = (projectId: string) => `new:${projectId}`;
/** The draft of a workspace's next thread. */
export const newThreadDraftKey = (workspaceId: string) => `new-thread:${workspaceId}`;
/** The draft of a Project's next workspace. */
export const newWorkspaceDraftKey = (projectId: string) => `new-workspace:${projectId}`;
/** The commit message being written in a workspace's Changes panel. */
export const commitMessageKey = (workspaceId: string) => `commit:${workspaceId}`;
