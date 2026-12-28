import type { Session, Workspace } from "@loom/contract";
import { expect } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { sampleSessions } from "../chats/chat-samples.ts";
import { sampleRun, sampleWorkspace } from "./workspace-samples.ts";
import { WorkspaceStateTag } from "./workspace-state.tsx";

const idle = sampleSessions[1] as Session;

const meta = preview.meta({
  component: WorkspaceStateTag,
  tags: ["ai-generated"],
});

const inState = (fields: Partial<Workspace>): Workspace => ({ ...sampleWorkspace, ...fields });

/** Each story checks that the tag says the state in words. */
function says(words: string) {
  return async ({ canvas }: { canvas: { getByText: (text: string) => HTMLElement } }) => {
    await expect(canvas.getByText(words)).toBeVisible();
  };
}

export const Creating = meta.story({
  args: { workspace: inState({ state: "creating", sessionId: null }) },
  play: says("Making the Worktree"),
});

export const SettingUp = meta.story({
  args: { workspace: inState({ state: "setting-up", sessionId: null }) },
  play: says("Running setup"),
});

export const SetupFailed = meta.story({
  args: { workspace: inState({ state: "setup-failed", sessionId: null }) },
  play: says("Setup failed"),
});

/** Open, without an agent: a message starts one. */
export const NoAgent = meta.story({
  args: { workspace: inState({ sessionId: null }) },
  play: says("No agent"),
});

/** Open, before the client knows its Session. */
export const Starting = meta.story({
  args: { workspace: inState({}) },
  play: says("Starting"),
});

/** Open: the Session's own state says how the agent is doing. */
export const Working = meta.story({
  args: { workspace: inState({}), session: { ...idle, state: "working" } },
  play: says("Working"),
});

export const NeedsYou = meta.story({
  args: { workspace: inState({}), session: { ...idle, state: "needs-you" } },
  play: says("Needs you"),
});

export const Idle = meta.story({
  args: { workspace: inState({}), session: idle },
  play: says("Idle"),
});

/** Claude is done and the Check is green. */
export const ReadyToLand = meta.story({
  args: { workspace: inState({ check: sampleRun("check", "passed") }), session: idle },
  play: says("Ready to land"),
});

export const Landing = meta.story({
  args: { workspace: inState({ state: "landing" }), session: idle },
  play: says("Landing"),
});

export const Closing = meta.story({
  args: { workspace: inState({ state: "closing" }) },
  play: says("Closing"),
});

/** The Worktree's removal failed or was cut off; Close retries it. */
export const CloseFailed = meta.story({
  args: { workspace: inState({ state: "close-failed" }) },
  play: says("Close failed"),
});

export const Closed = meta.story({
  args: { workspace: inState({ state: "closed" }) },
  play: says("Closed"),
});

export const Landed = meta.story({
  args: {
    workspace: inState({
      state: "closed",
      landing: {
        route: "local",
        commit: "4d0af7b1c2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7",
        prUrl: null,
        checkOverride: null,
        at: 1_796_900_000_000,
        note: null,
      },
    }),
  },
  play: says("Landed"),
});

/** The Worktree couldn't be made. */
export const Failed = meta.story({
  args: { workspace: inState({ state: "failed", worktree: null, sessionId: null }) },
  play: says("Couldn't start"),
});
