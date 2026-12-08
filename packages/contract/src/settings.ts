// Settings: the person's preferences, stored on the server so every client
// shares them (plan step 3.6). Each field has a default, so a missing or
// unreadable stored value never stops Loom from starting.

import { z } from "zod";
import { liveOutput } from "./live.ts";
import { defineContract, procedure } from "./procedure.ts";
import { projectId } from "./project.ts";

export const themePreference = z.enum(["system", "light", "dark"]);

/** `Mod+Shift+K`: modifiers in the order Mod, Ctrl, Alt, Shift, then one key. */
export const chord = z.string().regex(/^(?:(?:Mod|Ctrl|Alt|Shift)\+)*[^+]+$/);

export const settings = z.object({
  theme: themePreference,
  /**
   * Action id → the chords that replace its default shortcuts on every
   * platform. An empty list leaves the action without a shortcut.
   */
  keybindings: z.record(z.string().min(1), z.array(chord)),
  /** Project ids as the person ordered them; Projects not listed follow, oldest first. */
  projectOrder: z.array(projectId),
  /**
   * Where new Worktrees go, as an absolute path on the server. Null is the
   * default, `<home>/loom/worktrees` (docs/decisions/worktrees.md).
   */
  worktreeRoot: z.string().min(1).nullable(),
  /** The person has been through the first run's checklist (plan step 5.7). */
  firstRunDone: z.boolean(),
  /** The Worktree root Loom excluded from Windows Defender, as it can't always read the list back. */
  defenderExcludedRoot: z.string().nullable(),
});
export type Settings = z.infer<typeof settings>;

/** Some fields; each replaces the stored value whole. */
export const settingsPatch = settings.partial();
export type SettingsPatch = z.infer<typeof settingsPatch>;

export const defaultSettings: Settings = {
  theme: "system",
  keybindings: {},
  projectOrder: [],
  worktreeRoot: null,
  firstRunDone: false,
  defenderExcludedRoot: null,
};

export const settingsContract = defineContract({
  /** Every setting, kept live: a snapshot, then each change as a patch. */
  get: procedure({ permission: "read", callers: ["person", "agent"] }).output(
    liveOutput(settings, settingsPatch),
  ),
  update: procedure({ permission: "admin", callers: ["person"] })
    .input(settingsPatch)
    .output(settings),
});
