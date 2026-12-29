// What the person has typed into a composer and not sent: its words, per Chat,
// kept while they move around, with the context chips added to it. Not a Draft,
// which is a file's unsaved edits (GLOSSARY.md). `new:<projectId>` holds a
// Project's next Chat, and with it how its agent will work.

import { touchSized } from "@loom/ui/lib/touch";
import { create } from "zustand";
import type { AgentWay } from "./agent-choice.tsx";
import { chipKey, type ContextChip, type PlacedMention } from "./context-chips.ts";

/** What a composer sends, put back when sending fails. */
export interface Sent {
  words: string;
  mentions?: readonly PlacedMention[];
  chips: ContextChip[];
}

/**
 * What a composer's message goes to: a chat, a new one in a Project (null for one across
 * all of them), or another one in a Workspace.
 */
export type SendsTo = { chat: string } | { project: string | null } | { workspace: string };

interface ComposerState {
  /** The words typed into each composer, by its key. */
  words: Record<string, string>;
  /** The Pages mentioned in them, in their order. Only picking one from the list adds one. */
  mentions: Record<string, readonly PlacedMention[]>;
  /** The context chips of each composer. */
  chips: Record<string, ContextChip[]>;
  /** The files being made ready for each composer (message-files.ts), a large photo for a moment. */
  adding: Record<string, readonly File[]>;
  /**
   * The composers whose message was sent before its files were there, and what each goes
   * to: it goes by itself, wherever the person is by then (waiting-messages.tsx). Null for
   * one that goes only from where it stands.
   */
  sendsLater: Record<string, SendsTo | null>;
  /** How the agent of a chat not started yet will work, as far as the person picked it. */
  ways: Record<string, Partial<AgentWay>>;
  /** The Project a chat not started yet goes to, where the person picks one; null for all of them. */
  projects: Record<string, string | null>;
  /** The chat composer shown now, which context from a menu goes to. */
  agentComposer: string | null;
  /** Context added by a menu while no chat composer shows: the next one takes it. */
  waiting: ContextChip[];
  /** What Ask Claude put on a composer by itself, until it is sent. */
  offered: { key: string; chips: readonly ContextChip[] } | null;
  /** The composer that takes the focus as soon as it shows, though it may show already. */
  focusAsked: string | null;
  /**
   * The message boxes that show, by their key, each with the key it writes under: its
   * own, or once it has started a chat that chat's, until the chat shows in its place.
   */
  boxes: Record<string, string>;
  /** Without `mentions` the words mention no Page. */
  setWords(key: string, text: string, mentions?: readonly PlacedMention[]): void;
  /** Adds chips to a composer; one it holds already isn't added twice. */
  addChips(key: string, chips: readonly ContextChip[]): void;
  removeChip(key: string, chip: ContextChip): void;
  startAdding(key: string, files: readonly File[]): void;
  /** One is ready, or can't be added; returns the composer it is for now. */
  doneAdding(file: File): string | undefined;
  /** The message goes by itself once it can. */
  sendLater(key: string, to: SendsTo | null): void;
  /** It doesn't any more: it goes now, or the person writes on. Says whether it did until now. */
  notLater(key: string): boolean;
  /**
   * Puts what the person looks at on a composer, in place of what was put there
   * the last time, on this composer or another; nothing only takes that away.
   */
  offer(key: string, chips: readonly ContextChip[]): void;
  setWay(key: string, change: Partial<AgentWay>): void;
  setProject(key: string, projectId: string | null): void;
  /** Puts words from elsewhere on Home's composer, for a chat across all Projects, below what it holds. */
  askAcrossProjects(words: string): void;
  askForFocus(key: string | null): void;
  /** Clears a composer's words and chips, its Project, and how its agent would work. */
  clearComposer(key: string): void;
  /**
   * Takes the words, their Mentions and the chips off a composer, to send them: what comes
   * after is the next message.
   */
  take(key: string): Sent;
  /** Puts back what a composer sent, before what was written there since. */
  restore(key: string, sent: Sent): void;
  /**
   * What a composer started is there, a chat say: what was written there since goes on
   * to that one's own, and the composer is as new. A box that shows it writes on there.
   */
  handOn(key: string, to: string): void;
  /** A box shows, and writes under its own key. */
  showBox(key: string): void;
  /** It is gone; returns the key it wrote under. */
  hideBox(key: string): string;
  setAgentComposer(key: string | null): void;
  /** Context for the chat composer that shows, from a menu. */
  addToAgentContext(chips: readonly ContextChip[]): void;
}

export const useComposerStore = create<ComposerState>()((set, get) => ({
  words: {},
  mentions: {},
  chips: {},
  adding: {},
  sendsLater: {},
  ways: {},
  projects: {},
  agentComposer: null,
  waiting: [],
  offered: null,
  focusAsked: null,
  boxes: {},
  setWords: (key, text, mentions = none) => set((state) => written(state, key, text, mentions)),
  addChips: (key, added) =>
    set((state) => ({ chips: { ...state.chips, [key]: merged(state.chips[key] ?? [], added) } })),
  removeChip: (key, chip) =>
    set((state) => ({
      chips: {
        ...state.chips,
        [key]: (state.chips[key] ?? []).filter((other) => chipKey(other) !== chipKey(chip)),
      },
    })),
  startAdding: (key, files) =>
    set(({ adding }) => ({ adding: { ...adding, [key]: [...(adding[key] ?? []), ...files] } })),
  doneAdding: (file) => {
    const [key, files] = Object.entries(get().adding).find(([, all]) => all.includes(file)) ?? [];
    if (key === undefined || !files) return undefined;
    const rest = files.toSpliced(files.indexOf(file), 1);
    set(({ adding }) => ({ adding: { ...adding, [key]: rest } }));
    return key;
  },
  sendLater: (key, to) => set(({ sendsLater }) => ({ sendsLater: { ...sendsLater, [key]: to } })),
  notLater: (key) => {
    const { [key]: to, ...sendsLater } = get().sendsLater;
    if (to === undefined) return false;
    set({ sendsLater });
    return true;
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
  setWay: (key, change) =>
    set((state) => ({ ways: { ...state.ways, [key]: { ...state.ways[key], ...change } } })),
  setProject: (key, projectId) =>
    set((state) => ({ projects: { ...state.projects, [key]: projectId } })),
  askAcrossProjects: (words) => {
    const held = get().words[homeComposerKey]?.trimEnd() ?? "";
    if (held !== words) {
      // The Pages mentioned in what it holds stay where they stand.
      const { [homeComposerKey]: mentions = none } = held ? get().mentions : {};
      get().setWords(homeComposerKey, held ? `${held}\n${words}` : words, mentions);
    }
    get().setProject(homeComposerKey, null);
    // On a touch screen that would bring up a keyboard, over what is already written.
    if (!touchSized()) get().askForFocus(homeComposerKey);
  },
  askForFocus: (key) => set({ focusAsked: key }),
  clearComposer: (key) => {
    get().notLater(key);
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
    });
  },
  take: (key) => {
    get().notLater(key);
    const { words, mentions, chips } = get();
    set((state) => ({
      ...written(state, key, "", none),
      chips: { ...state.chips, [key]: [] },
      ...(state.offered?.key === key ? { offered: null } : {}),
    }));
    return { words: words[key] ?? "", mentions: mentions[key] ?? none, chips: chips[key] ?? [] };
  },
  restore: (key, sent) =>
    set((state) => {
      const { words, mentions } = joined(
        { words: sent.words, mentions: sent.mentions ?? none },
        { words: state.words[key] ?? "", mentions: state.mentions[key] ?? none },
      );
      return {
        ...written(state, key, words, mentions),
        chips: { ...state.chips, [key]: merged(sent.chips, state.chips[key] ?? []) },
      };
    }),
  handOn: (key, to) => {
    set(({ boxes }) => (key in boxes ? { boxes: { ...boxes, [key]: to } } : {}));
    get().restore(to, get().take(key));
    get().clearComposer(key);
    // A file that is still being made ready goes along too.
    set(({ adding: { [key]: more = [], ...adding } }) =>
      more.length > 0 ? { adding: { ...adding, [to]: [...(adding[to] ?? []), ...more] } } : {},
    );
  },
  showBox: (key) => set(({ boxes }) => ({ boxes: { ...boxes, [key]: key } })),
  hideBox: (key) => {
    const { [key]: wrote = key, ...boxes } = get().boxes;
    set({ boxes });
    return wrote;
  },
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

/** These words in a composer, in place of what it has. */
const written = (
  state: ComposerState,
  key: string,
  text: string,
  mentions: readonly PlacedMention[],
): Pick<ComposerState, "words"> & Partial<Pick<ComposerState, "mentions">> => ({
  words: { ...state.words, [key]: text },
  // Most composers' words mention nothing: the same list then stays.
  ...(mentions.length > 0 || state.mentions[key]?.length
    ? { mentions: { ...state.mentions, [key]: mentions } }
    : {}),
});

/** Whether something was written in a composer, or added to it. */
export function isWritten(key: string): boolean {
  const { words, chips, adding } = useComposerStore.getState();
  return Boolean(words[key]) || Boolean(chips[key]?.length) || Boolean(adding[key]?.length);
}

type Words = Required<Pick<Sent, "words" | "mentions">>;

/** Two messages as one, each a paragraph, with the Mentions of both where their names now stand. */
function joined(first: Words, second: Words): Words {
  if (!first.words.trim()) return second;
  if (!second.words.trim()) return first;
  const before = `${first.words}\n\n`;
  const moved = second.mentions.map(({ pageId, at: { from, to } }) => ({
    pageId,
    at: { from: from + before.length, to: to + before.length },
  }));
  return { words: before + second.words, mentions: [...first.mentions, ...moved] };
}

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
/** Home's message box, for a Chat in the Project picked there, or across all. */
export const homeComposerKey = "home";
/** The quick note being written (quick-note/quick-note-store.ts). */
export const quickNoteKey = "quick-note";
/** The words of a Workspace's next chat. */
export const newWorkspaceChatKey = (workspaceId: string) => `new-thread:${workspaceId}`;
/**
 * What is written in New Workspace after a first message was sent, until Claude starts on
 * that one, in a chat which then takes it.
 */
export const firstChatKey = (workspaceId: string) => `first-chat:${workspaceId}`;
/** The words of a Project's next workspace. */
export const newWorkspaceComposerKey = (projectId: string) => `new-workspace:${projectId}`;
/** The commit message being written in a workspace's Changes panel. */
export const commitMessageKey = (workspaceId: string) => `commit:${workspaceId}`;
