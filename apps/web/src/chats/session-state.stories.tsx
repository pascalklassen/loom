import type { Session } from "@loom/contract";
import { expect } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { SessionStateIcon } from "./session-state.tsx";

// A Session's state as an icon named in words, wherever a thread is listed:
// the Agent panel, the workspace tree, the Needs-you inbox.

const meta = preview.meta({
  component: SessionStateIcon,
  tags: ["ai-generated"],
});

const idle: Pick<Session, "state" | "lastTurn"> = { state: "idle", lastTurn: null };

/** A turn runs: a spinning icon. */
export const Working = meta.story({
  args: { session: { ...idle, state: "working" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByLabelText("Working")).toHaveClass("animate-spin");
  },
});

/** A turn waits on the person: the mark colour. */
export const NeedsYou = meta.story({
  args: { session: { ...idle, state: "needs-you" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByLabelText("Needs you")).toHaveClass("text-link");
  },
});

/** A turn cut off by a restart. */
export const Interrupted = meta.story({
  args: { session: { ...idle, state: "interrupted" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByLabelText("Interrupted")).toBeVisible();
  },
});

/** No turn runs, and the last one went well. */
export const Idle = meta.story({
  args: { session: idle },
  play: async ({ canvas }) => {
    await expect(canvas.getByLabelText("Idle")).toHaveClass("text-muted-foreground");
  },
});

/** No turn runs, and the last one failed: the destructive colour. */
export const Failed = meta.story({
  args: {
    session: { state: "idle", lastTurn: { verdict: "failure", at: 1, error: "It broke." } },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByLabelText("Failed")).toHaveClass("text-destructive");
  },
});
