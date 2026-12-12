// What the person has typed into a composer and not sent (docs/decisions/
// frontend-state.md, "Local UI"): its words, per Chat, kept while they move
// around, with the context chips added to it (docs/decisions/ui-and-editor.md,
// Context chips). Not a Draft, which is a file's unsaved edits (GLOSSARY.md).
// `new:<projectId>` holds a Project's next Chat.

import { create } from "zustand";
import { chipKey, type ContextChip } from "./context-chips.ts";

/** What a composer sent, put back when sending fails. */
export interface Sent {
  words: string;
  chips: ContextChip[];
}

interface ComposerState {
  /** The words typed into each composer, by its key. */
  words: Record<string, string>;
  /** The context chips of each composer. */
  chips: Record<string, ContextChip[]>;
  /** The Agent panel's composer shown now, which context from a menu goes to. */
  agentComposer: string | null;
  /** Context added by a menu while no Agent panel composer shows: the next one takes it. */
  waiting: ContextChip[];
  setWords(key: string, text: string): void;
  clearWords(key: string): void;
  /** Adds chips to a composer; one it holds already isn't added twice. */
  addChips(key: string, chips: readonly ContextChip[]): void;
  removeChip(key: string, chip: ContextChip): void;
  /** Clears a composer's words and chips. */
  clearComposer(key: string): void;
  /** Puts back what a composer sent. */
  restore(key: string, sent: Sent): void;
  setAgentComposer(key: string | null): void;
  /** Context for the Agent panel's composer, from a menu. */
  addToAgentContext(chips: readonly ContextChip[]): void;
}

export const useComposerStore = create<ComposerState>()((set, get) => ({
  words: {},
  chips: {},
  agentComposer: null,
  waiting: [],
  setWords: (key, text) => set((state) => ({ words: { ...state.words, [key]: text } })),
  clearWords: (key) =>
    set((state) => {
      const { [key]: _gone, ...words } = state.words;
      return { words };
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
      const { [key]: _words, ...words } = state.words;
      const { [key]: _chips, ...chips } = state.chips;
      return { words, chips };
    }),
  restore: (key, sent) =>
    set((state) => ({
      words: { ...state.words, [key]: sent.words },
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

export const newChatComposerKey = (projectId: string) => `new:${projectId}`;
/** The words of a workspace's next thread. */
export const newThreadComposerKey = (workspaceId: string) => `new-thread:${workspaceId}`;
/** The words of a Project's next workspace. */
export const newWorkspaceComposerKey = (projectId: string) => `new-workspace:${projectId}`;
/** The commit message being written in a workspace's Changes panel. */
export const commitMessageKey = (workspaceId: string) => `commit:${workspaceId}`;
