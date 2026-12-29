// What the person has typed into a composer and not sent: its words, per Chat,
// kept while they move around, with the context chips added to it. Not a Draft,
// which is a file's unsaved edits (GLOSSARY.md). `new:<projectId>` holds a
// Project's next Chat, and with it how its agent will work.

import { create } from "zustand";
import type { AgentWay } from "./agent-choice.tsx";
import { chipKey, type ContextChip, type PlacedMention } from "./context-chips.ts";

/** What a composer sent, put back when sending fails. */
export interface Sent {
  words: string;
  mentions?: readonly PlacedMention[];
  chips: ContextChip[];
}

interface ComposerState {
  /** The words typed into each composer, by its key. */
  words: Record<string, string>;
  /** The Pages mentioned in them, in their order. Only picking one from the list adds one. */
  mentions: Record<string, readonly PlacedMention[]>;
  /** The context chips of each composer. */
  chips: Record<string, ContextChip[]>;
  /** How the agent of a chat not started yet will work, as far as the person picked it. */
  ways: Record<string, Partial<AgentWay>>;
  /** The Project a chat not started yet goes to, where the person picks one. */
  projects: Record<string, string>;
  /** The chat composer shown now, which context from a menu goes to. */
  agentComposer: string | null;
  /** Context added by a menu while no chat composer shows: the next one takes it. */
  waiting: ContextChip[];
  /** What Ask Claude put on a composer by itself, until it is sent. */
  offered: { key: string; chips: readonly ContextChip[] } | null;
  /** The composer that is asked to take the focus, until it has. */
  focusAsked: string | null;
  /** Without `mentions` the words mention no Page. */
  setWords(key: string, text: string, mentions?: readonly PlacedMention[]): void;
  clearWords(key: string): void;
  /** Adds chips to a composer; one it holds already isn't added twice. */
  addChips(key: string, chips: readonly ContextChip[]): void;
  removeChip(key: string, chip: ContextChip): void;
  /** Puts other chips in place of some a composer holds. */
  replaceChips(key: string, gone: readonly ContextChip[], added: readonly ContextChip[]): void;
  /**
   * Puts what the person looks at on a composer, in place of what was put there
   * the last time, on this composer or another; nothing only takes that away.
   */
  offer(key: string, chips: readonly ContextChip[]): void;
  askForFocus(key: string | null): void;
  setWay(key: string, change: Partial<AgentWay>): void;
  setProject(key: string, projectId: string): void;
  /** Clears a composer's words and chips, its Project, and how its agent would work. */
  clearComposer(key: string): void;
  /** Puts back what a composer sent. */
  restore(key: string, sent: Sent): void;
  setAgentComposer(key: string | null): void;
  /** Context for the chat composer that shows, from a menu. */
  addToAgentContext(chips: readonly ContextChip[]): void;
}

export const useComposerStore = create<ComposerState>()((set, get) => ({
  words: {},
  mentions: {},
  chips: {},
  ways: {},
  projects: {},
  agentComposer: null,
  waiting: [],
  offered: null,
  focusAsked: null,
  setWords: (key, text, mentions = none) =>
    set((state) => ({
      words: { ...state.words, [key]: text },
      // Most composers' words mention nothing: the same list then stays.
      ...(mentions.length > 0 || state.mentions[key]?.length
        ? { mentions: { ...state.mentions, [key]: mentions } }
        : {}),
    })),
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
  replaceChips: (key, gone, added) => {
    const keys = new Set(gone.map(chipKey));
    set((state) => ({
      chips: {
        ...state.chips,
        [key]: merged(
          (state.chips[key] ?? []).filter((chip) => !keys.has(chipKey(chip))),
          added,
        ),
      },
    }));
  },
  offer: (key, chips) => {
    const { offered, removeChip } = get();
    for (const chip of offered?.chips ?? []) removeChip(offered!.key, chip);
    // One the person added is theirs, and stays when the next is offered.
    const theirs = new Set(get().chips[key]?.map(chipKey));
    const own = chips.filter((chip) => !theirs.has(chipKey(chip)));
    set({ offered: own.length > 0 ? { key, chips: own } : null });
    get().addChips(key, own);
  },
  askForFocus: (key) => set({ focusAsked: key }),
  setWay: (key, change) =>
    set((state) => ({ ways: { ...state.ways, [key]: { ...state.ways[key], ...change } } })),
  setProject: (key, projectId) =>
    set((state) => ({ projects: { ...state.projects, [key]: projectId } })),
  clearComposer: (key) =>
    set((state) => {
      const { [key]: _words, ...words } = state.words;
      const { [key]: _mentions, ...mentions } = state.mentions;
      const { [key]: _chips, ...chips } = state.chips;
      const { [key]: _way, ...ways } = state.ways;
      const { [key]: _project, ...projects } = state.projects;
      return {
        words,
        mentions,
        chips,
        ways,
        projects,
        ...(state.offered?.key === key ? { offered: null } : {}),
      };
    }),
  restore: (key, sent) =>
    set((state) => ({
      words: { ...state.words, [key]: sent.words },
      mentions: { ...state.mentions, [key]: sent.mentions ?? none },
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

const none: readonly PlacedMention[] = [];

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
/** Home's message box, for a Chat in the Project picked there. */
export const homeComposerKey = "home";
/** The words of a Workspace's next chat. */
export const newWorkspaceChatKey = (workspaceId: string) => `new-thread:${workspaceId}`;
/** The words of a Project's next workspace. */
export const newWorkspaceComposerKey = (projectId: string) => `new-workspace:${projectId}`;
/** The commit message being written in a workspace's Changes panel. */
export const commitMessageKey = (workspaceId: string) => `commit:${workspaceId}`;
