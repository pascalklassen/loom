import type { Session } from "@loom/contract";
import { expect } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { SessionStateIcon, SessionStateTag } from "./session-state.tsx";

// A Session's state as an icon named in words, wherever a chat is
// listed: the sidebar, a Project's page, the Inbox.

const meta = preview.meta({
  component: SessionStateIcon,
  tags: ["ai-generated"],
});

const idle: Pick<Session, "state" | "lastTurn"> = { state: "idle", lastTurn: null };

/** A turn runs: the status's ring. */
export const Working = meta.story({
  args: { session: { ...idle, state: "working" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("img", { name: "Working" })).toBeVisible();
  },
});

/** A turn waits on the person: the status's dot. */
export const NeedsYou = meta.story({
  args: { session: { ...idle, state: "needs-you" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("img", { name: "Needs you" })).toBeVisible();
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

/** Beside a chat's title: a status on its colour, and any other state on a quiet tag. */
export const Tags = meta.story({
  args: { session: idle },
  render: () => (
    <ul className="flex flex-col items-start gap-2">
      {[
        { ...idle, state: "working" as const },
        { ...idle, state: "needs-you" as const },
        { ...idle, state: "interrupted" as const },
        idle,
        { ...idle, lastTurn: { verdict: "failure" as const, at: 1, error: "It broke." } },
      ].map((session, index) => (
        <li key={index} className="flex">
          <SessionStateTag session={session} />
        </li>
      ))}
    </ul>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Working",
      "Needs you",
      "Interrupted",
      "Idle",
      "Failed",
    ]);
  },
});
