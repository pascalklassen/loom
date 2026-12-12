import type { Session, Workspace } from "@loom/contract";
import { expect } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { sampleSessions } from "../chats/chat-samples.ts";
import { WorkspaceStateIcon, workspaceStateLabel } from "./workspace-state.tsx";

const landing: NonNullable<Workspace["landing"]> = {
  route: "local",
  commit: "4d0af7b1c2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7",
  prUrl: null,
  checkOverride: null,
  at: 1_796_900_000_000,
  note: null,
};

const meta = preview.meta({
  component: WorkspaceStateIcon,
  tags: ["ai-generated"],
  // As the Workspace page shows it: the icon, then the state in words.
  render: (args) => (
    <span className="flex items-center gap-2 text-row">
      <WorkspaceStateIcon {...args} />
      {workspaceStateLabel(args.workspace, args.session)}
    </span>
  ),
});

/** Each story checks that the icon is named after the state it shows. */
function labelled(name: string) {
  return async ({ canvas }: { canvas: { getByLabelText: (text: string) => HTMLElement } }) => {
    await expect(canvas.getByLabelText(name)).toBeVisible();
  };
}

export const Creating = meta.story({
  args: { workspace: { state: "creating" } },
  play: labelled("Making the Worktree"),
});

export const SettingUp = meta.story({
  args: { workspace: { state: "setting-up" } },
  play: labelled("Running setup"),
});

export const SetupFailed = meta.story({
  args: { workspace: { state: "setup-failed" } },
  play: labelled("Setup failed"),
});

/** Open, before the client knows its Session. */
export const Starting = meta.story({
  args: { workspace: { state: "open" } },
  play: labelled("Starting"),
});

/** Open: the Session's own state says how the agent is doing. */
export const OpenWithItsSession = meta.story({
  args: { workspace: { state: "open" }, session: sampleSessions[1] as Session },
});

export const Landing = meta.story({
  args: { workspace: { state: "landing" } },
  play: labelled("Landing"),
});

export const Closing = meta.story({
  args: { workspace: { state: "closing" } },
  play: labelled("Closing"),
});

/** The Worktree's removal failed or was cut off; Close retries it. */
export const CloseFailed = meta.story({
  args: { workspace: { state: "close-failed" } },
  play: labelled("Close failed"),
});

export const Closed = meta.story({
  args: { workspace: { state: "closed", landing: null } },
  play: labelled("Closed"),
});

export const Landed = meta.story({
  args: { workspace: { state: "closed", landing } },
  play: labelled("Landed"),
});

/** The Worktree couldn't be created. */
export const Failed = meta.story({
  args: { workspace: { state: "failed" } },
  play: labelled("Couldn't start"),
});
