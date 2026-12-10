// The Doctor (plan step 5.7): checks that what Loom needs on this machine is
// there and working, each with a fix in plain words. The first run shows the
// same checks as a checklist.

import { z } from "zod";
import { defineContract, procedure } from "./procedure.ts";

export const doctorCheckId = z.enum([
  "claude",
  "claude-sign-in",
  "gh",
  "git",
  "long-paths",
  "worktree-root",
  "defender",
  "path",
  "remote-access",
]);
export type DoctorCheckId = z.infer<typeof doctorCheckId>;

/** A fix Loom can make itself, when the person asks. */
export const doctorAction = z.enum([
  /** Excludes the Worktree root from Windows Defender's scanning, after a UAC prompt. */
  "add-defender-exclusion",
]);
export type DoctorAction = z.infer<typeof doctorAction>;

export const doctorCheck = z.object({
  id: doctorCheckId,
  title: z.string(),
  /** `skip`: the check doesn't apply here, such as Defender off Windows. */
  status: z.enum(["pass", "fail", "skip"]),
  /** What Loom found. */
  detail: z.string(),
  /** What to do about a failure, in plain words. */
  fix: z.string().nullable(),
  action: doctorAction.nullable(),
});
export type DoctorCheck = z.infer<typeof doctorCheck>;

export const doctorReport = z.object({
  checks: z.array(doctorCheck),
  /** Milliseconds since the epoch. */
  ranAt: z.int().nonnegative(),
});
export type DoctorReport = z.infer<typeof doctorReport>;

export const doctorContract = defineContract({
  /** Runs every check. Takes a few seconds: it starts claude, gh, git and PowerShell. */
  run: procedure({ permission: "read", callers: ["person"] }).output(doctorReport),
  /** Makes a fix Loom can make itself, then checks again. */
  fix: procedure({ permission: "admin", callers: ["person"] })
    .input(z.object({ action: doctorAction }))
    .output(doctorCheck),
});
